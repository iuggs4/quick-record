const $ = id => document.getElementById(id);
let busy = false, page = 'home';
let editingBill = null, editingList = false;
let editorRequest=0,billsView='timeline';
let selectedBillDate=localDay(new Date());
let timelineWidth=0;
function message(text, saved=false){
  const notice=$('entry').open ? $('entry-notice') : $('notice');
  notice.textContent=text;
  notice.dataset.saved=String(saved);
  if(saved && notice.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches){
    notice.animate([{transform:'scale(.96)'},{transform:'scale(1.025)'},{transform:'none'}],
      {duration:420,easing:'cubic-bezier(.22,1,.36,1)'});
  }
}
const money = cents => {const [yuan,fraction]=amountText(Math.abs(cents)).split('.');return (cents<0?'-':'')+Number(yuan).toLocaleString('zh-CN')+'.'+fraction;};
function syncAmountDisplay(input){
  const measure=$(input.id+'-measure');
  measure.textContent=input.value || '0.0';
  measure.className='amount-measure'+(input.value.length>11?' long':input.value.length>8?' medium':'');
}
function setBusy(value){
  busy=value;
  for(const id of ['save','amount','income-save','income-amount','edit-bills','finish-editing','edit-date','expend-tab','income-tab','close-entry']) $(id).disabled=value;
  for(const form of entryForms){
    $(form.save).textContent=value?'保存中…':editingBill?'保存修改':'完成';
    for(const button of $(form.categories).children)button.disabled=value;
  }
  setTemplateBusy(value);
}
const entryForms = [
  {type:'expense',amount:'amount',save:'save',categories:'categories',values:categories,label:'支出'},
  {type:'income',amount:'income-amount',save:'income-save',categories:'income-categories',values:incomeCategories,label:'收入'}
];
for(const form of entryForms){
  let category='其他';
  function choose(value){if(busy)return;category=value;for(const button of $(form.categories).children)button.setAttribute('aria-pressed',String(button.textContent===value));}
  form.choose=choose;
  for(const value of form.values){const button=document.createElement('button');button.textContent=value;button.onclick=()=>choose(value);$(form.categories).append(button);}choose(category);
  $(form.save).onclick=async()=>{
    if(busy || !$('entry').open || $('entry').dataset.closing || $('entry-main').hidden || $('entry-tabs').dataset.type!==form.type)return;
    const original=editingBill;
    try{
      const cents=parseAmount($(form.amount).value);setEntryDate($('edit-date').value);setBusy(true);
      const createdAt=changeBillDate(original?.createdAt || new Date().toISOString(),$('edit-date').value);
      const bill={id:original?.id || crypto.randomUUID(),type:form.type,amount:cents,category,createdAt};
      if(original)await storage.update(bill,original);else await storage.add(bill);
      $(form.amount).value='';syncAmountDisplay($(form.amount));message(original?'账单已更新':'已记下这笔'+form.label,true);
      if(page==='home')renderHome();else{selectedBillDate=localDay(new Date(bill.createdAt));renderTimeline();renderBills();}
    }catch(error){message(error.message);return;}finally{setBusy(false);}
    if(original)await closeEntry();
  };
  $(form.amount).addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();$(form.save).click();}});
  $(form.amount).addEventListener('input',event=>syncAmountDisplay(event.target));
  $(form.amount).closest('.amount-field').addEventListener('click',()=>$(form.amount).focus());
}
let homeDate = '';
let selectedHomeMonth=null;
let homeRequest=0,billsRequest=0;
let calendarStamp='';
function setReadState(name,state,text){
  const today=new Date();
  $('today').dateTime=localDay(today);
  $('today').textContent=today.toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'});
  $(name).dataset.readState=state;
  $(name==='home'?'home-cards':'bill-list').setAttribute('aria-busy',String(state==='loading'));
  $(name+'-read-status').textContent=text;
  $(name+'-retry').hidden=state!=='error';
  if(name==='bills')$('calendar-days').setAttribute('aria-busy',String(state==='loading'));
}
const counters=new WeakMap();
function showMoney(id,cents,prefix=''){
  const node=$(id),start=Number(node.dataset.cents || 0);
  if(node.dataset.cents===String(cents))return;
  node.dataset.cents=String(cents);
  const length=money(cents).length;
  node.dataset.size=length>14?'long':length>9?'medium':'normal';
  counters.get(node)?.cancel();
  counters.delete(node);
  if(start===cents || !node.animate || matchMedia('(prefers-reduced-motion: reduce)').matches){
    node.textContent=prefix+money(cents);
    return;
  }
  node.textContent=prefix+money(start);
  const animation=node.animate([{transform:'scale(.99)'},{transform:'scale(1.025)'},{transform:'none'}],
    {duration:560,easing:'cubic-bezier(.22,1,.36,1)'});
  counters.set(node,animation);
  function count(){
    if(counters.get(node)!==animation)return;
    const progress=animation.effect.getComputedTiming().progress;
    if(progress===null || progress>=1 || matchMedia('(prefers-reduced-motion: reduce)').matches){
      node.textContent=prefix+money(cents);
      animation.cancel();
      counters.delete(node);
      return;
    }
    node.textContent=prefix+money(Math.round(start+(cents-start)*progress));
    requestAnimationFrame(count);
  }
  requestAnimationFrame(count);
}
async function renderHome(){
  const request=++homeRequest;
  const now = new Date();
  homeDate = localDay(now);
  setReadState('home','loading',$('home-cards').dataset.date?'正在更新，统计仍为上次读取结果。':'正在读取账单…');
  try {
    dateFromDay(homeDate);
    const bills = await storage.all();
    if(request!==homeRequest)return;
    const week=recentExpenses([],now);
    const days = dailyExpenses(bills.filter(bill=>{
      const day=localDay(new Date(bill.createdAt));return day>=week[0].date && day<=week[week.length-1].date;
    }));
    const expense = monthlyTotal(bills, now);
    const income = monthlyTotal(bills, now, 'income');
    const remaining = walletRemaining(expense, income);
    renderDailyChart(recentExpenses(days, now));
    renderDailyOverview(days, now);
    const month=selectedHomeMonth?dateFromDay(selectedHomeMonth+'-01'):now;
    const cardExpense=selectedHomeMonth?monthlyTotal(bills,month):expense;
    const cardIncome=selectedHomeMonth?monthlyTotal(bills,month,'income'):income;
    $('home-month').textContent = month.getFullYear()+'/'+(month.getMonth()+1);
    $('home-month').dateTime = localDay(month).slice(0,7);
    const active=document.activeElement;
    $('home-prev').disabled=$('home-month').dateTime==='0100-01';
    $('home-next').disabled=!selectedHomeMonth;
    if((active===$('home-prev') || active===$('home-next')) && active.disabled){
      $('monthly-card').focus({preventScroll:true});
    }
    showMoney('home-income',cardIncome);
    showMoney('wallet-expense',expense);
    showMoney('wallet-remaining',remaining);
    $('wallet-progress').value = Math.max(0,Math.min(150000,remaining));
    $('wallet-progress').setAttribute('aria-valuetext','剩余 '+money(remaining)+' 元，预算 1500 元');
    $('wallet-progress').hidden = false;
    showMoney('home-expense',cardExpense,'¥');
    showMoney('home-expense-detail',cardExpense);
    $('home-cards').dataset.date=homeDate;
    setReadState('home',bills.length?'ready':'empty',bills.length?'':'暂无账单，记一笔开始记录。');
  } catch(error) {
    if(request!==homeRequest)return;
    setReadState('home','error','读取失败：'+error.message+($('home-cards').dataset.date?'。统计仍为上次读取结果。':''));
  }
}
function shiftHomeMonth(direction){
  const current=localDay(new Date()).slice(0,7),[year,month]=(selectedHomeMonth || current).split('-').map(Number);
  const index=year*12+month-1+direction;
  const next=String(Math.floor(index/12)).padStart(4,'0')+'-'+String(index%12+1).padStart(2,'0');
  if(index<100*12 || next>current)return;
  selectedHomeMonth=next===current?null:next;
  return renderHome();
}
function enableMonthlySwipe(card){
  let drag=null;
  card.addEventListener('pointerdown',event=>{
    if(event.isPrimary===false || event.button!==0 || event.target?.closest('button'))return;
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,horizontal:false};
  });
  card.addEventListener('pointermove',event=>{
    if(!drag || drag.id!==event.pointerId)return;
    const x=event.clientX-drag.x,y=event.clientY-drag.y;
    if(!drag.horizontal){
      if(Math.abs(y)>8 && Math.abs(y)>=Math.abs(x)){drag=null;return;}
      if(Math.abs(x)<8 || Math.abs(x)<=Math.abs(y))return;
      drag.horizontal=true;card.setPointerCapture(event.pointerId);
    }
    card.style.transform='translateX(clamp(-2.8vw,'+Math.max(-80,Math.min(80,x))+'px,2.8vw))';
  });
  card.addEventListener('pointerleave',()=>{if(drag && !drag.horizontal)drag=null;});
  function finish(event){
    if(!drag || drag.id!==event.pointerId)return;
    const previous=drag;drag=null;card.style.transform='';
    if(card.hasPointerCapture(event.pointerId))card.releasePointerCapture(event.pointerId);
    const distance=event.clientX-previous.x;
    if(event.type==='pointerup' && previous.horizontal && Math.abs(distance)>=40)shiftHomeMonth(distance>0?-1:1);
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'])card.addEventListener(name,finish);
  card.addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight'].includes(event.key))return;
    event.preventDefault();shiftHomeMonth(event.key==='ArrowLeft'?-1:1);
  });
}
function renderDailyChart(days){
  const total = days.reduce((sum,day)=>sum+day.total,0);
  if(!Number.isSafeInteger(total)) throw new Error('七天支出合计超出可显示范围');
  $('weekly-summary').textContent = '花费 '+money(total)+' 元';
  $('daily-chart').replaceChildren();
  const max = Math.max(1,...days.map(day=>day.total));
  for(const day of days){
    const share = day.total/max;
    const percentage = (share*100).toFixed(1).replace(/\.0$/,'')+'%';
    const column = document.createElement('div');column.className='chart-day';column.setAttribute('role','listitem');
    column.setAttribute('aria-label',day.date+' 支出 '+money(day.total)+' 元，相对最高花费日 '+percentage);
    column.title=day.date+'：'+money(day.total)+' 元（'+percentage+'）';
    const value=document.createElement('span');value.className='chart-value';value.textContent=percentage;
    const track=document.createElement('div');track.className='bar-track';track.setAttribute('aria-hidden','true');
    const bar=document.createElement('div');bar.className=share?'bar-fill':'bar-fill zero';
    bar.style.height=share*100+'%';
    bar.style.backgroundColor='hsl(0, 0%, '+(70-share*54)+'%)';
    track.append(bar);
    const label=document.createElement('time');label.dateTime=day.date;label.textContent=Number(day.date.slice(5,7))+'/'+Number(day.date.slice(8));
    column.append(value,track,label);$('daily-chart').append(column);
  }
}
function renderDailyOverview(days, now = new Date()){
  const today = localDay(now);
  const day=days.find(day=>day.date===today) ?? {total:0,bills:[]};
  const group=document.createElement('section');group.className='overview-day';
  const heading=document.createElement('div');heading.className='overview-heading';
  const date=document.createElement('time');date.dateTime=today;date.textContent=today;
  const summary=document.createElement('span');summary.textContent='¥'+money(day.total);summary.setAttribute('aria-label','当日总金额 '+money(day.total)+' 元');heading.append(date,summary);group.append(heading);
  for(const bill of [...day.bills].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt))){
    const row=document.createElement('div');row.className='overview-transaction';row.setAttribute('data-category',bill.category);
    const description=document.createElement('div');description.textContent=bill.category;
    const time=document.createElement('time');time.dateTime=bill.createdAt;time.textContent=new Date(bill.createdAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});description.append(time);
    const value=document.createElement('strong');value.textContent='− ¥'+money(bill.amount);row.append(description,value);group.append(row);
  }
  $('daily-overview').replaceChildren(group);
}
async function renderBills(){
  const request=++billsRequest,selected=selectedBillDate,list=$('bill-list');
  const grid=$('calendar-days');
  if(billsView!=='calendar' || $('calendar-view').dataset.month!==selected.slice(0,7))grid.replaceChildren();
  const focused=grid.children.length && grid.contains(document.activeElement) && document.activeElement.dataset.date;
  for(const button of grid.children){
    if(!button.dataset.date)continue;
    button.setAttribute('aria-pressed',String(button.dataset.date===selected));
    button.tabIndex=button.dataset.date===(focused || selected)?0:-1;
  }
  $('calendar-summary').textContent='';
  if(!grid.children.length)$('calendar-legend').textContent='';
  if(list.dataset.date!==selected){list.replaceChildren();delete list.dataset.date;}
  setReadState('bills','loading',selected+' 正在读取账单…'+(list.dataset.date || grid.children.length?' 日历或列表仍为上次读取结果。':''));
  try{
    const all=await storage.all();
    if(request!==billsRequest || selected!==selectedBillDate)return;
    const bills=all.filter(bill=>localDay(new Date(bill.createdAt))===selected).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
    const calendar=billsView==='calendar'?calendarMonth(all,selected):null;
    if(calendar){
      // 同月只切换选中日时保留原按钮，避免重建后 focus() 滚动页面。
      const stamp=localDay(new Date())+JSON.stringify(calendar.days);
      if(grid.children.length && stamp===calendarStamp){
        if(list.dataset.date!==selected)grid.dataset.motion='select';
        renderCalendarSummary(calendar,selected);
      }else{
        grid.dataset.motion=grid.children.length?'select':'month';
        renderCalendar(calendar,selected);
        calendarStamp=stamp;
      }
    }
    list.replaceChildren();
    if(bills.length){
      const group=document.createElement('section');group.className='card bill-day';
      const heading=document.createElement('h2');heading.className='bill-date';
      const date=document.createElement('time');date.dateTime=selected;date.textContent=selected;heading.append(date);
      group.append(heading);list.append(group);
      for(const bill of bills){
        const row=document.createElement('div'); row.className='bill';
        row.dataset.type=bill.type || 'expense';row.dataset.category=bill.category;
        const description=document.createElement('div');description.textContent=bill.category;
        const time=document.createElement('time');time.dateTime=bill.createdAt;time.textContent=new Date(bill.createdAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});description.append(time);
        const tag=document.createElement('span');tag.className='tag '+row.dataset.type;
        tag.textContent=bill.type==='income'?'收入':'支出';description.append(tag);
        const value=document.createElement('strong');value.textContent=(bill.type==='income'?'+ ¥':'− ¥')+money(bill.amount);
        const actions=document.createElement('div');actions.className='bill-value';actions.append(value);
        if(editingList){const edit=document.createElement('button');edit.className='edit-bill';edit.textContent='编辑';edit.setAttribute('aria-label','编辑 '+bill.category+' '+money(bill.amount)+' 元账单');edit.onclick=()=>openBillEditor(bill);actions.append(edit);}
        row.append(description,actions);group.append(row);
      }
    }
    list.dataset.date=selected;
    const hasRecords=calendar?calendar.hasRecords:bills.length;
    const status=calendar?.hasErrors?'部分日期合计超出范围，仍可查看和编辑单笔账单。':hasRecords?'':calendar?calendar.month+' 当月无记录':selected+' 暂无账单';
    setReadState('bills',hasRecords?'ready':'empty',status);
  }catch(error){
    if(request!==billsRequest || selected!==selectedBillDate)return;
    setReadState('bills','error',selected+' 读取失败：'+error.message+(list.dataset.date || grid.children.length?'。日历或列表仍为上次读取结果。':''));
  }
}
function updateTodayShortcut(){
  $('back-to-today').hidden=selectedBillDate===localDay(new Date());
}
function returnToToday(){
  const today=localDay(new Date()),rail=$('date-timeline');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const index=[...rail.children].findIndex(button=>button.dataset.date===today);
  if(billsView==='timeline'&&!reduced&&index>=0&&Math.abs(rail.scrollLeft-index*timelineStep(rail))>1){
    rail.scrollTo({left:index*timelineStep(rail),behavior:'smooth'});return;
  }
  const direction=selectedBillDate<today?1:-1;
  selectedBillDate=today;renderTimeline();renderBills();
  if(!reduced)rail.animate([{opacity:.4,transform:'translateX('+direction*24+'px)'},{opacity:1,transform:'translateX(0)'}],{duration:360,easing:'cubic-bezier(.22,1,.36,1)'});
}
function timelineStep(rail){return (rail.clientWidth+8)/7;}
function updateTimelineTicks(rail){
  const center=rail.scrollLeft/timelineStep(rail);
  [...rail.children].forEach((button,index)=>button.style.setProperty('--tick-height',Math.max(6,24-Math.abs(index-center)*6)+'px'));
}
function renderTimeline(){
  const selected=dateFromDay(selectedBillDate);
  const [year,month]=selectedBillDate.split('-').map(Number);
  const rail=$('date-timeline'),restoreFocus=rail.contains(document.activeElement);rail.replaceChildren();
  $('timeline-month').textContent=String(year).padStart(4,'0')+' / '+String(month).padStart(2,'0');
  $('month-picker').value=selectedBillDate.slice(0,7);
  $('timeline-status').textContent='已选择 '+selectedBillDate;updateTodayShortcut();
  if(billsView==='calendar')return;
  timelineWidth=rail.clientWidth;
  rail.style.setProperty('--day-width',timelineStep(rail)-8+'px');
  const dates=[-1,0,1].flatMap(offset=>{
    const date=new Date(selected);date.setDate(1);date.setMonth(date.getMonth()+offset);return monthDates(date);
  });
  for(const [index,date] of dates.entries()){
    const button=document.createElement('button');button.dataset.date=date;button.tabIndex=date===selectedBillDate?0:-1;
    button.setAttribute('aria-label',date);button.setAttribute('aria-pressed',String(date===selectedBillDate));
    const weekday=document.createElement('span');weekday.textContent=['周日','周一','周二','周三','周四','周五','周六'][new Date(date+'T12:00:00').getDay()];
    const number=document.createElement('strong');number.textContent=Number(date.slice(8));button.append(weekday,number);
    button.onclick=()=>rail.scrollTo({left:index*timelineStep(rail),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
    button.onkeydown=event=>{
      if(!['ArrowLeft','ArrowRight'].includes(event.key))return;
      event.preventDefault();
      const next=index+(event.key==='ArrowLeft'?-1:1),target=rail.children[next];
      if(!target)return;
      target.focus({preventScroll:true});rail.scrollTo({left:next*timelineStep(rail),behavior:'auto'});settleTimeline();
    };
    rail.append(button);
  }
  rail.scrollTo({left:dates.indexOf(selectedBillDate)*timelineStep(rail),behavior:'auto'});
  updateTimelineTicks(rail);
  if(restoreFocus)[...rail.children].find(button=>button.dataset.date===selectedBillDate)?.focus({preventScroll:true});
  $('timeline-status').textContent='已选择 '+selectedBillDate;
  updateTodayShortcut();
}
function settleTimeline(){
  const rail=$('date-timeline');if(page!=='bills'||billsView!=='timeline'||!rail.children.length||rail.dataset.dragging)return;
  const index=Math.max(0,Math.min(rail.children.length-1,Math.round(rail.scrollLeft/timelineStep(rail))));
  const date=rail.children[index].dataset.date;
  if(date===selectedBillDate)return;
  const previousMonth=selectedBillDate.slice(0,7);
  selectedBillDate=date;
  updateTodayShortcut();
  for(const button of rail.children){button.setAttribute('aria-pressed',String(button.dataset.date===date));button.tabIndex=button.dataset.date===date?0:-1;}
  $('timeline-status').textContent='已选择 '+date;renderBills();
  if(date.slice(0,7)!==previousMonth)renderTimeline();
}
function enableMouseTimeline(rail){
  let drag=null, suppressClick=false;
  rail.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='mouse'||event.button!==0)return;
    suppressClick=false;
    drag={id:event.pointerId,start:event.clientX,scroll:rail.scrollLeft,last:event.clientX,time:event.timeStamp,velocity:0,moved:false};
  });
  rail.addEventListener('pointermove',event=>{
    if(!drag||event.pointerId!==drag.id)return;
    if(!drag.moved&&Math.abs(event.clientX-drag.start)<4)return;
    if(!drag.moved){drag.moved=true;rail.dataset.dragging='true';rail.setPointerCapture(event.pointerId);}
    event.preventDefault();
    drag.velocity=(drag.last-event.clientX)/Math.max(1,event.timeStamp-drag.time);
    rail.scrollLeft=drag.scroll+drag.start-event.clientX;
    drag.last=event.clientX;drag.time=event.timeStamp;
  });
  function finish(event){
    if(!drag||event.pointerId!==drag.id)return;
    const current=drag;drag=null;
    if(!current.moved)return;
    suppressClick=true;delete rail.dataset.dragging;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    const velocity=event.type==='pointercancel'||event.timeStamp-current.time>100?0:current.velocity;
    const projected=rail.scrollLeft+(reduced?0:Math.max(-360,Math.min(360,velocity*160)));
    const step=timelineStep(rail);
    const index=Math.max(0,Math.min(rail.children.length-1,Math.round(projected/step)));
    rail.scrollTo({left:index*step,behavior:reduced?'auto':'smooth'});
    if(rail.hasPointerCapture(event.pointerId))rail.releasePointerCapture(event.pointerId);
  }
  rail.addEventListener('pointerup',finish);
  rail.addEventListener('pointercancel',finish);
  rail.addEventListener('pointerleave',()=>{if(drag&&!drag.moved)drag=null;});
  rail.addEventListener('click',event=>{
    if(!suppressClick)return;
    suppressClick=false;event.preventDefault();event.stopImmediatePropagation();
  },true);
}
const dateRail=$('date-timeline');
$('back-to-today').onclick=returnToToday;
new ResizeObserver(()=>{if(page==='bills'&&dateRail.clientWidth&&dateRail.clientWidth!==timelineWidth)renderTimeline();}).observe(dateRail);
$('month-picker').addEventListener('click',event=>{
  try{event.target.showPicker?.();}catch{event.target.focus();}
});
$('month-picker').addEventListener('change',event=>{
  try{
    const days=monthDates(dateFromDay(event.target.value+'-01'));
    selectedBillDate=days.find(day=>Number(day.slice(8))>=Number(selectedBillDate.slice(8))) || days[days.length-1];
    renderTimeline();renderBills();
  }catch(error){event.target.value=selectedBillDate.slice(0,7);message(error.message);}
});
enableMouseTimeline(dateRail);
dateRail.addEventListener('scroll',()=>updateTimelineTicks(dateRail));
if('onscrollend' in dateRail)dateRail.addEventListener('scrollend',settleTimeline);
else{
  let settleTimer;
  dateRail.addEventListener('scroll',()=>{clearTimeout(settleTimer);settleTimer=setTimeout(settleTimeline,180);});
}
async function openBillEditor(bill){
  if(busy || $('entry').open || $('entry').inert)return;
  const request=++editorRequest,date=selectedBillDate,view=billsView;
  setBusy(true);message('正在读取最新账单…');
  let latest;
  try{
    latest=await storage.get(bill.id);
  }catch(error){
    if(request===editorRequest)message(error.message);
    return;
  }finally{
    if(request===editorRequest)setBusy(false);
  }
  if(request!==editorRequest)return;
  if(date!==selectedBillDate || view!==billsView){message('');return;}
  try{
    if(!latest)throw new Error('账单已不存在，请刷新列表');
    resetEntryAmounts();selectEntryType(latest.type || 'expense');
    editingBill={...latest};
    const form=entryForms.find(form=>form.type===(latest.type || 'expense'));
    form.choose(latest.category);$(form.amount).value=amountText(latest.amount);syncAmountDisplay($(form.amount));
    $('quick-add-title').textContent='Edit Bill';
    $('edit-date').value=localDay(new Date(latest.createdAt));delete $('edit-date').dataset.lastDate;
    for(const item of entryForms)$(item.save).textContent='保存修改';
    message('');syncTemplateEntry();$('entry').showModal();
    try{setEntryDate($('edit-date').value);}catch(error){message(error.message);}
  }catch(error){
    if(!$('entry').open){editingBill=null;resetEntryAmounts();setBusy(false);}
    message(error.message);
  }
}
function resetEntryAmounts(){
  for(const id of ['amount','income-amount']){ $(id).value='';syncAmountDisplay($(id)); }
}
function selectEntryType(type){
  if(busy)return;
  if($('entry-tabs').dataset.type!==type)resetEntryAmounts();
  $('entry-tabs').dataset.type=type;
  $('expense-panel').hidden=type!=='expense';
  $('income-panel').hidden=type!=='income';
  for(const tab of document.querySelectorAll('#entry-tabs button')){
    const selected=tab.dataset.type===type;
    tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;
  }
  $('entry-notice').textContent='';
  syncTemplateEntry();
}
const entryTabs=[...document.querySelectorAll('#entry-tabs button')];
for(const tab of entryTabs){
  tab.onclick=()=>selectEntryType(tab.dataset.type);
  tab.onkeydown=event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();
    const next=event.key==='Home'?entryTabs[0]:event.key==='End'?entryTabs[1]:entryTabs.find(item=>item!==tab);
    selectEntryType(next.dataset.type);next.focus();
  };
}
function setEntryDate(value){
  const input=$('edit-date');
  const day=value || input.dataset.lastDate || localDay(new Date());
  dateFromDay(day);input.value=day;
  input.dataset.lastDate=input.value;
}
for(const event of ['change','blur'])$('edit-date').addEventListener(event,()=>{
  try{setEntryDate($('edit-date').value);}catch(error){message(error.message);}
});
function selectNav(name){
  for(const tab of document.querySelectorAll('nav button')){
    tab.removeAttribute('aria-current');if(tab.dataset.page===name)tab.setAttribute('aria-current','page');
  }
}
for(const button of document.querySelectorAll('nav button')) button.onclick=()=>{
  if(busy || $('entry').inert)return;
  if(button.dataset.page==='entry'){
    $('entry-notice').textContent='';
    try{setEntryDate(localDay(new Date()));syncTemplateEntry();$('entry').showModal();refreshTemplates();}catch(error){message(error.message);}return;
  }
  page=button.dataset.page;
  for(const name of ['home','bills']) $(name).hidden=name!==page;
  selectNav(page);
  message('');if(page==='home')renderHome();else{renderTimeline();renderBills();}window.scrollTo(0,0);
};
async function closeEntry(){
  const panel=$('entry');
  if(busy || !panel.open || panel.dataset.closing)return;
  panel.dataset.closing='true';
  panel.inert=true;
  let animation;
  try{
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
      const style=getComputedStyle(panel);
      animation=panel.animate([{transform:style.transform,opacity:style.opacity},{transform:'translateY(100%)',opacity:0}],{duration:280,easing:'cubic-bezier(.22,1,.36,1)',fill:'forwards'});
      await animation.finished;
    }
  }catch{
    // 动画取消时仍要完成用户请求的关闭操作。
  }finally{
    panel.close();animation?.cancel();delete panel.dataset.closing;
  }
}
$('close-entry').onclick=closeEntry;
$('entry').addEventListener('cancel',event=>{event.preventDefault();closeEntry();});
$('entry').addEventListener('close',()=>{
  ++editorRequest;editingBill=null;resetTemplateManager();
  resetEntryAmounts();selectNav(page);
  $('quick-add-title').textContent='Quick Add';for(const form of entryForms)$(form.save).textContent='完成';
  $('edit-date').value='';
  $('entry').inert=false;
});
$('entry').addEventListener('click',event=>{if(event.target===$('entry')){const rect=$('entry').getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)closeEntry();}});
$('more').onclick=()=>{ $('more-menu').hidden=!$('more-menu').hidden;$('more').setAttribute('aria-expanded',String(!$('more-menu').hidden)); };
document.addEventListener('pointerdown',event=>{
  if(!$('more-menu').hidden&&!event.target.closest('.bill-menu')){
    $('more-menu').hidden=true;$('more').setAttribute('aria-expanded','false');
  }
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!$('more-menu').hidden){
    $('more-menu').hidden=true;$('more').setAttribute('aria-expanded','false');$('more').focus();
  }
});
function setBillEditing(value){
  if(busy)return;
  editingList=value;
  $('edit-bills').setAttribute('aria-pressed',String(editingList));
  $('more').hidden=editingList;$('finish-editing').hidden=!editingList;
  $('more-menu').hidden=true;$('more').setAttribute('aria-expanded','false');renderBills();
  $(editingList?'finish-editing':'more').focus();
}
$('edit-bills').onclick=()=>setBillEditing(true);
$('finish-editing').onclick=()=>setBillEditing(false);
function selectCalendarDate(day){
  try{dateFromDay(day);}catch(error){message(error.message);return;}
  selectedBillDate=day;renderTimeline();renderBills();
}
function selectBillsView(view){
  billsView=view;
  $('date-timeline').hidden=view!=='timeline';$('calendar-view').hidden=view!=='calendar';
  $('timeline-view').setAttribute('aria-pressed',String(view==='timeline'));
  $('calendar-toggle').setAttribute('aria-pressed',String(view==='calendar'));
  renderTimeline();renderBills();
}
$('timeline-view').onclick=()=>selectBillsView('timeline');
$('calendar-toggle').onclick=()=>selectBillsView('calendar');
$('home-prev').onclick=()=>shiftHomeMonth(-1);
$('home-next').onclick=()=>shiftHomeMonth(1);
$('view-bills').onclick=()=>document.querySelector('nav [data-page="bills"]').click();
function enableSheet(panel){
  const heading=panel.querySelector('.sheet-heading'),viewport=window.visualViewport;
  const mobile=matchMedia('(max-width: 767px), (pointer: coarse) and (max-height: 500px)');
  let drag=null,frame=0;
  function fitKeyboard(){
    frame=0;
    if(!panel.open || panel.dataset.closing || !mobile.matches)return;
    const bottom=Math.max(0,window.innerHeight-viewport.height-viewport.offsetTop);
    panel.style.setProperty('--keyboard',bottom+'px');
    panel.style.setProperty('--visible-height',viewport.height+'px');
    const field=document.activeElement;
    if(!panel.contains(field) || !field.matches('input,select'))return;
    // 只滚动输入所在的抽屉，避免 Safari 连带移动背景账单。
    const content=field.closest('.sheet-content');
    const rect=field.getBoundingClientRect(),bounds=content.getBoundingClientRect();
    if(rect.bottom>bounds.bottom-12)content.scrollTop+=rect.bottom-bounds.bottom+12;
    else if(rect.top<bounds.top+12)content.scrollTop+=rect.top-bounds.top-12;
  }
  function scheduleFit(){
    if(viewport && panel.open && !frame)frame=requestAnimationFrame(fitKeyboard);
  }
  viewport?.addEventListener('resize',scheduleFit);
  viewport?.addEventListener('scroll',scheduleFit);
  panel.addEventListener('focusin',scheduleFit);
  heading.addEventListener('pointerdown',event=>{
    if(!mobile.matches || busy || panel.dataset.closing || !event.isPrimary || event.button!==0 || event.target.closest('button'))return;
    drag={id:event.pointerId,start:event.clientY};
    heading.setPointerCapture(event.pointerId);
    panel.dataset.dragging='true';
  });
  heading.addEventListener('pointermove',event=>{
    if(drag?.id!==event.pointerId)return;
    panel.style.transform='translateY('+Math.max(0,event.clientY-drag.start)+'px)';
  });
  function finish(event){
    if(drag?.id!==event.pointerId)return;
    const dismiss=event.type==='pointerup' && event.clientY-drag.start>Math.min(88,panel.offsetHeight*.2);
    drag=null;
    if(dismiss)closeEntry();
    delete panel.dataset.dragging;
    panel.style.transform='';
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])heading.addEventListener(type,finish);
  panel.addEventListener('close',()=>{
    cancelAnimationFrame(frame);frame=0;
    drag=null;
    delete panel.dataset.dragging;
    panel.style.removeProperty('transform');
    panel.style.removeProperty('--visible-height');
    panel.style.removeProperty('--keyboard');
    for(const content of panel.querySelectorAll('.sheet-content'))content.scrollTop=0;
  });
}
enableSheet($('entry'));
const slots={'home-cards':$('home-cards'),'form-extra':$('form-extra'),'bill-actions':$('bill-actions'),'more-menu':$('menu-extra')};
const modules=new Set();
window.Ledger=Object.freeze({readBills:()=>storage.all(),addBill:bill=>storage.add(bill).then(result=>{scheduleRefresh();return result;}),register(module){if(!module||typeof module.id!=='string'||modules.has(module.id)||!slots[module.slot]||typeof module.mount!=='function')throw new Error('扩展模块无效或重复');module.mount(slots[module.slot],window.Ledger);modules.add(module.id);}});
if(location.protocol !== 'file:' && 'serviceWorker' in navigator){
  navigator.serviceWorker.register('./sw.js').then(async()=>{
    await navigator.serviceWorker.ready;
    $('offline').textContent='离线资源已准备好';
  }).catch(()=>{
    $('offline').dataset.error='true';
    $('offline').textContent='离线资源准备失败，请联网重新打开';
  });
}
enableMonthlySwipe($('monthly-card'));
let refreshTimer;
function refreshVisiblePage(){
  clearTimeout(refreshTimer);refreshTimer=undefined;
  if(document.hidden)return;
  if(page==='home')return renderHome();
  updateTodayShortcut();return renderBills();
}
function scheduleRefresh(){
  clearTimeout(refreshTimer);refreshTimer=undefined;
  if(!document.hidden)refreshTimer=setTimeout(refreshVisiblePage,50);
}
function refreshHomeDate(){
  if(document.hidden)return;
  if(page==='bills')updateTodayShortcut();
  else if(homeDate!==localDay(new Date()))scheduleRefresh();
}
for(const name of ['home','bills'])$(name+'-retry').onclick=refreshVisiblePage;
setInterval(refreshHomeDate,60000);
document.addEventListener('visibilitychange',scheduleRefresh);
window.addEventListener('pageshow',scheduleRefresh);
initTemplates();
scheduleRefresh();









