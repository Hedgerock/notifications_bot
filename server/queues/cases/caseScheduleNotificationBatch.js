import * as services from "../../service/index.js";
import {AppCoreConstants} from "../../constants/AppCoreConstantsClass.js";
import {getNotificationSchedules} from "../../workers/utils/getNotificationSchedules.js";
import {notificationOperations,notificationBlock} from "../../utils/notificationUpdates.js";
import {buildTelegramMessages} from "../../utils/telegramMessages.js";

export async function caseScheduleNotificationBatch(job) {
    const fields=job.data.currentFields,service=services.notificationService;
    if(!Array.isArray(fields.operations) || !fields.operations.length || fields.operations.length>3) throw new TypeError("Invalid notification batch");
    const options={notificationFor:fields.notification_for,userId:fields.user_id,groupId:fields.group_id,
        queues:fields.selected_codes.map(code=>({code})),timeBeforeNotify:fields.time_before_notify};
    const scrapper=services.getScrapper(),view=await scrapper.getScheduleView();
    const schedule=getNotificationSchedules(view,options.queues).find(s=>s.scheduleDate===fields.schedule_date);
    if(!schedule) return {status:'obsolete'};
    const probe=notificationOperations(service,options,schedule,null);
    const baseline=await service.getScheduleBaseline(probe.context);
    const {context,operations}=notificationOperations(service,options,schedule,baseline);
    const requested=new Set(fields.operations.map(op=>op.code));
    const accepted=[];
    for(const operation of operations.filter(op=>requested.has(op.code))) {
        if(await service.getDeliveryState(operation)) continue;
        if(operation.kind==='initial' && await service.isLegacyEventSent(operation)) {
            await service.beginDelivery(operation,true);await service.commitScheduleBaseline(context,[],true);continue;
        }
        scrapper.assertScheduleViewCurrent(view);
        if(await service.beginDelivery(operation)) accepted.push(operation);
    }
    if(!accepted.length) return {status:'suppressed'};
    const title=`${accepted.some(op=>op.kind==='change')?'Изменения графика':'Напоминание об отключениях'} · ${schedule.scheduleDate}`;
    const parts=buildTelegramMessages(title,accepted.map(notificationBlock));
    const results=[];let firstError;
    for(const part of parts) {
        try {
            const message=await AppCoreConstants.TELEGRAM_BOT.sendMessage(context.recipientId,part.text,{parse_mode:'HTML'});
            results.push({part,ok:true,messageId:message?.message_id});
        } catch(error) {
            firstError ??= error;
            results.push({part,ok:false,rejected:error?.code==='ETELEGRAM' && error?.response?.body?.ok===false});
        }
    }
    const confirmed=accepted.filter(op=>results.filter(result=>result.part.queueCodes.includes(op.code)).every(result=>result.ok));
    if(confirmed.length) await service.commitScheduleBaseline(context,confirmed);
    for(const op of accepted) {
        const relevant=results.filter(result=>result.part.queueCodes.includes(op.code));
        const sent=relevant.filter(result=>result.ok).length;
        const status=sent===relevant.length?'sent':sent===0 && relevant.every(result=>result.rejected)?'rejected':'unknown';
        await service.finishDelivery(op,status,{sentParts:sent,totalParts:relevant.length});
    }
    if(firstError) throw firstError;
    return {status:'sent',parts:parts.length,queues:confirmed.map(op=>op.code)};
}
