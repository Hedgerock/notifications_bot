import {recordDevScenario} from "../../helpers/recordDevScenario.js";
import {afterAll,afterEach,beforeEach,expect,jest,test} from '@jest/globals';

const queues=Array.from({length:12},(_,i)=>({code:`${Math.floor(i/2)+1}.${i%2+1}`}));
const selectors={STATUS_ENABLE:'on',STATUS_PROBABLY:'maybe',STATUS_OFF:'off',STATUS_SURE_OFF:'extra'};
const originalEnv=Object.fromEntries(Object.keys(selectors).map(key=>[key,process.env[key]]));
let send,content,getQueues,groupService,status,tomorrow,callback;
const validate=jest.fn(),update=jest.fn(),close=jest.fn(),groupsMenu=jest.fn();
jest.unstable_mockModule('../../../service/index.js',()=>({
    userService:{getUserQueues:getQueues},getQueue:()=>({getInvolvedQueues:content})
}));
jest.unstable_mockModule('../../../service/group/GroupService.js',()=>({groupService}));
jest.unstable_mockModule('../../../constants/AppCoreConstantsClass.js',()=>({AppCoreConstants:{TELEGRAM_BOT:{sendMessage:send}}}));
jest.unstable_mockModule('../../../utils/telegramBotUtils/botValidateCurrentSession.js',()=>({botValidateCurrentSession:validate}));
jest.unstable_mockModule('../../../utils/telegramBotUtils/commands/botOnUpdateFunction.js',()=>({botOnUpdateFunction:update}));
jest.unstable_mockModule('../../../utils/telegramBotUtils/commands/index.js',()=>({botOnGroupOptionsFunction:groupsMenu}));
jest.unstable_mockModule('../../../utils/telegramBotUtils/callbacks/cases/caseCloseOptionFunction.js',()=>({caseCloseOptionFunction:close}));
const plain=html=>html.replace(/<[^>]*>/g,'').replace(/&quot;/g,'"').replace(/&gt;/g,'>').replace(/&lt;/g,'<').replace(/&amp;/g,'&');

beforeEach(async()=>{
    jest.resetModules();Object.assign(process.env,selectors);
    send=jest.fn(async(_id,text,options)=>{
        if(typeof text!=='string' || plain(text).length>4096) throw Object.assign(new Error('400 message is too long'),{code:'ETELEGRAM'});
        return {message_id:1};
    });
    getQueues=jest.fn().mockResolvedValue({queues});
    groupService={getGroupsByUserId:jest.fn().mockResolvedValue([{group_id:'-100',is_subscriber:true,is_muted:false}]),getGroupQueues:jest.fn().mockResolvedValue(queues)};
    const hh=m=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
    const actualSelectedRows=Array.from({length:48},(_,i)=>({time:`${hh(i*30)}-${hh((i+1)*30)}`,values:queues.map(q=>({content:q.code,className:['maybe','off','extra'][i%3]}))}));
    content=jest.fn().mockResolvedValue({actualSelectedRows,actualQueuesKeys:queues.map(q=>q.code),startIndex:Object.fromEntries(queues.map(q=>[q.code,[[0,47]]]))});
    ({botOnStatusFunction:status}=await import('../../../utils/telegramBotUtils/commands/botOnStatusFunction.js'));
    ({botOnTomorrowStatusFunction:tomorrow}=await import('../../../utils/telegramBotUtils/commands/botOnTomorrowStatusFunction.js'));
    ({caseSendGroupStatusFunction:callback}=await import('../../../utils/telegramBotUtils/callbacks/cases/caseSendGroupStatusFunction.js'));
});
afterEach(async()=>{await recordDevScenario({name:expect.getState().currentTestName,send});jest.restoreAllMocks();});
afterAll(()=>{for(const[key,value]of Object.entries(originalEnv)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});

test('/status sends every selected queue across bounded HTML messages',async()=>{
    await status({from:{id:42}},{withGroupNotification:false});
    expect(send.mock.calls.length).toBeGreaterThanOrEqual(4);
    for(const[id,text,options]of send.mock.calls){expect(id).toBe(42);expect(options).toEqual({parse_mode:'HTML'});expect(plain(text).length).toBeLessThanOrEqual(4096);expect((text.match(/<b>Очередь /g)||[]).length).toBeLessThanOrEqual(3);}
    const all=send.mock.calls.map(([,text])=>text).join('\n');for(const queue of queues)expect(all).toContain(`Очередь ${queue.code}`);
    expect(all).toContain('Дополнительное отключение');
});
test('a small personal selection and all group queues both receive bounded answers',async()=>{
    getQueues.mockResolvedValue({queues:queues.slice(0,2)});
    await status({from:{id:42}});
    expect(send.mock.calls.some(([id])=>id===42)).toBe(true);
    expect(send.mock.calls.some(([id])=>id==='-100')).toBe(true);
    const groupText=send.mock.calls.filter(([id])=>id==='-100').map(([,text])=>text).join('\n');
    for(const queue of queues)expect(groupText).toContain(`Очередь ${queue.code}`);
});
test('/tomorrow uses HTML mode for every personal and group part',async()=>{
    await tomorrow({from:{id:42}});
    expect(content.mock.calls.every(([tomorrow])=>tomorrow===true)).toBe(true);
    expect(send.mock.calls.every(([,text,options])=>text.startsWith('<b>Завтра · ') && options?.parse_mode==='HTML')).toBe(true);
});
test('a group with no selected queues receives an explicit selection message',async()=>{
    groupService.getGroupQueues.mockResolvedValue([]);
    await status({from:{id:42}});
    expect(send.mock.calls.filter(([id])=>id==='-100')).toEqual([
        ['-100','Очереди не выбраны. Выберите очереди для получения графика.',{parse_mode:'HTML'}]
    ]);
});
test('the group callback sends all parts before confirming success',async()=>{
    await callback({from:{id:42}},'group_title_-100_todayContent');
    expect(send.mock.calls.some(([id])=>id==='-100')).toBe(true);
    expect(send.mock.calls.at(-1)[0]).toBe(42);
    expect(send.mock.calls.at(-1)[1]).toContain('успешно отправлена');
});
