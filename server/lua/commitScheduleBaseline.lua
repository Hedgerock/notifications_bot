-- notification-baseline-v2
local raw = redis.call('GET', KEYS[1])
local request = cjson.decode(ARGV[1])

if not raw and #request.operations == 0 and not request.knownDelivered then
    return 0
end

local state = raw and cjson.decode(raw) or {
    schemaVersion = 2,
    queues = {},
}

if state.schemaVersion ~= 2 then
    return redis.error_reply('Invalid schedule baseline')
end

-- Seed queues which have no confirmed baseline yet.
for code, graph in pairs(request.context.graphs) do
    if not state.queues[code] then
        state.queues[code] = {
            graph = graph,
            version = 'seed-' .. request.context.graphHashes[code],
            observedAt = request.context.observedAt,
            announced = {},
        }
    end
end

-- Merge confirmed operations while preserving a newer baseline.
for _, operation in ipairs(request.operations) do
    local current = state.queues[operation.code]

    if current.version == operation.beforeVersion
        or string.sub(current.version, 1, 5) == 'seed-'
        or request.context.observedAt > current.observedAt
    then
        current.graph = operation.graph
        current.version = operation.id
        current.observedAt = request.context.observedAt
    end

    current.announced = current.announced or {}

    for _, id in ipairs(operation.announcedIds) do
        current.announced[id] = true
    end
end

redis.call('SET', KEYS[1], cjson.encode(state))

return 1
