-- notification-change-reservation-v3
local request = cjson.decode(ARGV[1])

local function validStatus(value)
    return value == cjson.null
        or value == 'ENABLE'
        or value == 'PROBABLY'
        or value == 'POSSIBLE_OUTAGE'
        or value == 'OFF'
        or value == 'SURE_OFF'
end

local function validChanges(changes)
    if type(changes) ~= 'table' or #changes == 0 then
        error('Invalid reserved changes')
    end

    local previous = -1
    local count = 0

    for key, _ in pairs(changes) do
        if type(key) ~= 'number' or key < 1 or key ~= math.floor(key) then
            error('Invalid reserved changes')
        end

        count = count + 1
    end

    if count ~= #changes then
        error('Invalid reserved changes')
    end

    for _, change in ipairs(changes) do
        if type(change) ~= 'table'
            or type(change.start) ~= 'number'
            or type(change['end']) ~= 'number'
            or change.start ~= math.floor(change.start)
            or change['end'] ~= math.floor(change['end'])
            or change.start < 0
            or change['end'] > 1440
            or change.start < previous
            or change['end'] <= change.start
            or not validStatus(change.before)
            or not validStatus(change.after)
            or change.before == change.after
        then
            error('Invalid reserved change')
        end

        previous = change['end']
    end
end

local function projected(changes, cutoff)
    local result = {}

    for _, change in ipairs(changes) do
        if change['end'] > cutoff then
            result[#result + 1] = {
                start = math.max(change.start, cutoff),
                ['end'] = change['end'],
                before = change.before,
                after = change.after,
            }
        end
    end

    return result
end

local function same(first, second)
    if #first ~= #second then
        return false
    end

    for index, a in ipairs(first) do
        local b = second[index]

        if a.start ~= b.start
            or a['end'] ~= b['end']
            or a.before ~= b.before
            or a.after ~= b.after
        then
            return false
        end
    end

    return true
end

local function source(key, id)
    local raw = redis.call('GET', key)

    if not raw then
        error('Missing notification delivery source')
    end

    local state = cjson.decode(raw)

    if state.schemaVersion ~= 1
        or state.eventId ~= id
        or (
            state.status ~= 'sending'
            and state.status ~= 'sent'
            and state.status ~= 'unknown'
            and state.status ~= 'rejected'
        )
    then
        error('Invalid notification delivery state')
    end
end

-- Validate the requested change and the stored reservation history.
validChanges(request.changes)

local raw = redis.call('GET', KEYS[2])
local history = raw and cjson.decode(raw) or {
    schemaVersion = 1,
    attempts = {},
}

if history.schemaVersion ~= 1 or type(history.attempts) ~= 'table' then
    error('Invalid change reservations')
end

local count = 0

for key, _ in pairs(history.attempts) do
    if type(key) ~= 'number' or key < 1 or key ~= math.floor(key) then
        error('Invalid change reservations')
    end

    count = count + 1
end

if count ~= #history.attempts then
    error('Invalid change reservations')
end

for _, attempt in ipairs(history.attempts) do
    if type(attempt.id) ~= 'string'
        or #attempt.id ~= 74
        or string.sub(attempt.id, 1, 10) ~= 'change-v2-'
        or not string.match(string.sub(attempt.id, 11), '^[a-f0-9]+$')
        or attempt.stateKey
            ~= 'notification:delivery:v2:' .. string.sub(attempt.id, 11)
    then
        error('Invalid change reservation')
    end

    validChanges(attempt.changes)
end

-- Check the selected mode before appending a reservation.
if request.mode == 'remember' then
    source(KEYS[1], request.eventId)

    for _, attempt in ipairs(history.attempts) do
        if attempt.id == request.eventId then
            if attempt.stateKey ~= KEYS[1]
                or not same(
                    projected(attempt.changes, -1),
                    projected(request.changes, -1)
                )
            then
                error('Conflicting change reservation')
            end

            return 1
        end
    end
elseif request.mode == 'reserve' then
    if redis.call('EXISTS', KEYS[1]) == 1 then
        return 0
    end

    for index = 3, #KEYS do
        if redis.call('EXISTS', KEYS[index]) == 1 then
            return 0
        end
    end

    local candidate = projected(request.changes, request.cutoff)

    if #candidate == 0 then
        return 0
    end

    for _, attempt in ipairs(history.attempts) do
        if same(projected(attempt.changes, request.cutoff), candidate) then
            source(attempt.stateKey, attempt.id)

            return 0
        end
    end
else
    error('Invalid change reservation mode')
end

-- Persist the history and, for reserve, the delivery record atomically.
history.attempts[#history.attempts + 1] = {
    id = request.eventId,
    stateKey = KEYS[1],
    changes = request.changes,
}

if request.mode == 'reserve' then
    redis.call('SET', KEYS[1], request.record)
end

redis.call('SET', KEYS[2], cjson.encode(history))

return 1
