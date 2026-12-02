
import { useEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Badge } from '@capawesome/capacitor-badge';
import { Browser } from '@capacitor/browser';
import { clearToken, getToken, exchangeMobileCode, sendOtp, verifyOtp, sendAdminSignupCode, completeAdminSignup, getHuperaResource, postHuperaAction, getCashfreeSubscription, createCashfreeSubscriptionOrder, logoutPatient, sendPatientOtp, verifyPatientOtp, getPatientPortal, getPatientDirectory, getPublicBooking, createPublicBooking, postPatientPortalAction } from './huperaApi';
import {
  Activity, ArrowUpRight, Bell, Bot, CalendarCheck, CalendarDays,
  Check, CheckCircle2, ChevronDown, ChevronRight, Clock3, CreditCard,
  Download, Home, MessageCircle, Plus, Search, Send, Settings,
  ShieldCheck, Stethoscope, TrendingDown, TrendingUp,
  X, RefreshCw, Users, FileText, Sun, Moon, LogOut
} from 'lucide-react';
import './styles.css';
import { exportReportCsv, exportReportPdf, exportReportPng, type ReportExportSection } from './reportExports';

type Tab = 'Home'|'Inbox'|'Appointment'|'Reports'|'Settings';
type Msg = {id?:string;from:'customer'|'ai'|'human'|'system';text:string;time:string;type?:string;createdAt?:string;metadata?:any};
type Chat = {id:string;conversationId:string;bookingId?:string;name:string;phone:string;channel:string;handlingMode:string;needsAction:boolean;priorityType?:string;unreadCount:number;pendingRequestCount?:number;appointments:any[];payments:any[];initials:string;status:string;time:string;preview:string;department:string;doctor:string;date:string;day:string;slot:string;format:string;amount:number;payment:string;upi:string;transactionId?:string;messages:Msg[]};
type Block = {id:number;department:string;doctors:string[];from:string;to:string;fee:number;resourceId:string;resourceIds?:string[];serviceId:string};
type Day = {name:string;enabled:boolean;blocks:Block[]};

const initialChats:Chat[]=[];

const dayNames=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const initialDays:Day[]=dayNames.map(name=>({name,enabled:false,blocks:[]}));

async function loadCashfreeSdk(): Promise<any> {
  if ((window as any).Cashfree) return (window as any).Cashfree;
  await new Promise<void>((resolve,reject)=>{
    const existing=document.querySelector<HTMLScriptElement>('script[data-cashfree-sdk="true"]');
    if(existing){
      existing.addEventListener('load',()=>resolve(),{once:true});
      existing.addEventListener('error',()=>reject(new Error('Cashfree checkout could not load.')),{once:true});
      if((window as any).Cashfree)resolve();
      return;
    }
    const script=document.createElement('script');
    script.src='https://sdk.cashfree.com/js/v3/cashfree.js';
    script.async=true;
    script.dataset.cashfreeSdk='true';
    script.onload=()=>resolve();
    script.onerror=()=>reject(new Error('Cashfree checkout could not load. Check your internet connection.'));
    document.head.appendChild(script);
  });
  if(!(window as any).Cashfree)throw new Error('Cashfree checkout SDK is unavailable.');
  return (window as any).Cashfree;
}


function Trend({down=false}:{down?:boolean}) {
  return <svg className={'trend '+(down?'down':'')} viewBox="0 0 72 28"><polyline points={down?'0,5 12,9 24,7 36,16 48,13 60,21 72,24':'0,23 12,18 24,20 36,11 48,14 60,6 72,2'} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/><path d={down?'M0 5 L12 9 L24 7 L36 16 L48 13 L60 21 L72 24 L72 28 L0 28Z':'M0 23 L12 18 L24 20 L36 11 L48 14 L60 6 L72 2 L72 28 L0 28Z'} fill="currentColor" opacity=".1"/></svg>;
}

function Metric({icon:Icon,label,value,change,detail,down=false}:{icon:any;label:string;value:string;change:string;detail:string;down?:boolean}) {
  return <div className="metric-card"><div className="metric-top"><span className="metric-icon"><Icon size={18}/></span><span className={'metric-change '+(down?'negative':'positive')}>{down?<TrendingDown size={13}/>:<TrendingUp size={13}/>} {change}</span></div><strong className="metric-value">{value}</strong><b className="metric-label">{label}</b><div className="metric-foot"><small>{detail}</small><Trend down={down}/></div></div>;
}

function WorkspaceApp() {
  const [tab,setTab]=useState<Tab>('Home');
  const [chats,setChats]=useState<Chat[]>(initialChats);
  const [selected,setSelected]=useState('');
  const [mobileChatOpen,setMobileChatOpen]=useState(false);
  const [workspace,setWorkspace]=useState<any>({dashboard:null,employees:[],appointments:[],reports:null});
  const [dataLoading,setDataLoading]=useState(true);
  const [dataError,setDataError]=useState('');
  const [unreadNotifications,setUnreadNotifications]=useState(0);
  const pendingPushConversationRef=useRef<{conversationId:string;customerName:string}|null>(null);
  const workspaceRefreshQueued=useRef(false);
  const [notifications,setNotifications]=useState<any[]>([]);
  const [showNotifications,setShowNotifications]=useState(false);
  const [alertsEnabled,setAlertsEnabled]=useState(false);
  const [pushPermission,setPushPermission]=useState('unknown');
  const [pushError,setPushError]=useState('');
  const [search,setSearch]=useState('');
  const [reply,setReply]=useState('');
  const alertAudio=useRef<AudioContext|null>(null);
  const pushTokenRef=useRef('');
  const priorityInitialized=useRef(false);
  const workspaceSyncBusy=useRef(false);
  const threadSyncBusy=useRef(false);
  const previousPriorityIds=useRef<Set<string>>(new Set());
  const chatThreadRef=useRef<HTMLDivElement|null>(null);
  const chatNearBottomRef=useRef(true);
  const lastThreadSnapshotRef=useRef<{conversationId:string;messageId:string}|null>(null);
  const [pendingChatMessages,setPendingChatMessages]=useState(0);
  const [rescheduleBooking,setRescheduleBooking]=useState<any>(null);
  const [rescheduleDate,setRescheduleDate]=useState('');
  const [rescheduleTime,setRescheduleTime]=useState('');
  const [rescheduleSaving,setRescheduleSaving]=useState(false);
  const [toast,setToast]=useState('');
  const [days,setDays]=useState(initialDays);
  const [availabilityItems,setAvailabilityItems]=useState<any[]>([]);
  const [settingsData,setSettingsData]=useState<any>(null);
  const [settingsSaving,setSettingsSaving]=useState(false);
  const [timezone,setTimezone]=useState('Asia/Kolkata');
  const [slot,setSlot]=useState('30');
  const [buffer,setBuffer]=useState('15');
  const [service,setService]=useState('');
  const [format,setFormat]=useState('Phone / WhatsApp consultation');
  const [location,setLocation]=useState('');
  const [phone,setPhone]=useState('');
  const [email,setEmail]=useState('');
  const [showPreview,setShowPreview]=useState(false);
  const [period,setPeriod]=useState('7 days');
  const [settings,setSettings]=useState('Business profile');
  const [cashfreePaymentData,setCashfreePaymentData]=useState<any>(null);
  const [subscriptionRequired,setSubscriptionRequired]=useState('');
  const profilePhotoInput=useRef<HTMLInputElement|null>(null);
  const [profilePhotoBusy,setProfilePhotoBusy]=useState(false);

  // Theme preference is saved on this device/browser.
  const [theme,setTheme]=useState<'light'|'dark'>(() => {
    try {
      return localStorage.getItem('hupera-theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const active=chats.find(c=>c.id===selected)||{id:'',conversationId:'',name:'Select a conversation',phone:'',channel:'whatsapp',handlingMode:'AI',needsAction:false,priorityType:undefined,unreadCount:0,appointments:[],payments:[],initials:'?',status:'No conversation selected',time:'',preview:'',department:'—',doctor:'—',date:'—',day:'',slot:'—',format:'—',amount:0,payment:'—',upi:'',messages:[]};
  const human=String(active.handlingMode||'AI').toLowerCase()==='human';
  const filtered=useMemo(()=>chats.filter(c=>(c.name+' '+c.preview+' '+c.department+' '+c.upi+' '+c.status).toLowerCase().includes(search.toLowerCase())),[chats,search]);
  const pendingReviewCount=chats.reduce((total:any,chat:any)=>total+Math.max(0,Number(chat.unreadCount||0))+Math.max(0,Number(chat.pendingRequestCount||0))+(chat.needsAction&&Number(chat.pendingRequestCount||0)===0?1:0),0);
  const unreadNotificationItems=notifications.filter((item:any)=>!item.is_read).length;
  const notificationsNotCoveredByInbox=notifications.filter((item:any)=>!item.is_read&&(!item.conversation_id||!chats.some(chat=>chat.id===String(item.conversation_id)&&(Number(chat.unreadCount||0)>0||Number(chat.pendingRequestCount||0)>0||chat.needsAction)))).length;
  const bellBadgeCount=pendingReviewCount+notificationsNotCoveredByInbox+Math.max(0,unreadNotifications-unreadNotificationItems);

  useEffect(()=>{
    chatNearBottomRef.current=true;
    lastThreadSnapshotRef.current=null;
    setPendingChatMessages(0);
    const frame=window.requestAnimationFrame(()=>{
      const thread=chatThreadRef.current;
      if(thread)thread.scrollTop=thread.scrollHeight;
    });
    return()=>window.cancelAnimationFrame(frame);
  },[active.conversationId]);

  useEffect(()=>{
    const messages=active.messages||[];
    if(!active.conversationId||!messages.length)return;
    const last=messages[messages.length-1];
    const previous=lastThreadSnapshotRef.current;
    if(previous?.conversationId===active.conversationId&&previous.messageId!==String(last.id||'')){
      const previousIndex=messages.findIndex(message=>String(message.id||'')===previous.messageId);
      const added=previousIndex>=0?messages.slice(previousIndex+1):[last];
      const incoming=added.filter(message=>message.from==='customer').length;
      if(chatNearBottomRef.current){
        const frame=window.requestAnimationFrame(()=>{const thread=chatThreadRef.current;if(thread)thread.scrollTo({top:thread.scrollHeight,behavior:'smooth'});});
        setPendingChatMessages(0);
        lastThreadSnapshotRef.current={conversationId:active.conversationId,messageId:String(last.id||'')};
        return()=>window.cancelAnimationFrame(frame);
      }
      if(incoming>0)setPendingChatMessages(count=>count+incoming);
    }else if(!previous||previous.conversationId!==active.conversationId){
      const frame=window.requestAnimationFrame(()=>{const thread=chatThreadRef.current;if(thread)thread.scrollTop=thread.scrollHeight;});
      lastThreadSnapshotRef.current={conversationId:active.conversationId,messageId:String(last.id||'')};
      return()=>window.cancelAnimationFrame(frame);
    }
    lastThreadSnapshotRef.current={conversationId:active.conversationId,messageId:String(last.id||'')};
  },[active.conversationId,active.messages]);

  const handleChatThreadScroll=()=>{
    const thread=chatThreadRef.current;
    if(!thread)return;
    const atBottom=thread.scrollHeight-thread.scrollTop-thread.clientHeight<72;
    chatNearBottomRef.current=atBottom;
    if(atBottom)setPendingChatMessages(0);
  };

  const jumpToLatestChatMessage=()=>{
    const thread=chatThreadRef.current;
    if(!thread)return;
    chatNearBottomRef.current=true;
    thread.scrollTo({top:thread.scrollHeight,behavior:'smooth'});
    setPendingChatMessages(0);
  };

  const notify=(s:string)=>{
    setToast(s);
    window.setTimeout(()=>setToast(''),2600);
  };

  const refreshCashfreePayment=async(orderId?:string)=>{
    const result=await getCashfreeSubscription(orderId);
    setCashfreePaymentData(result);
    const subscription=result?.subscription||{};
    const status=String(subscription.status||'').toLowerCase();
    const end=subscription.current_period_end?new Date(subscription.current_period_end).getTime():0;
    if(!subscription.owner_entitlement&&(!['active','trialing'].includes(status)||!end||end<=Date.now())){
      setSubscriptionRequired('Your Hupera AI trial or subscription has expired. Purchase a subscription to unlock all workspace features.');
    }else if(subscription.owner_entitlement||(['active','trialing'].includes(status)&&end>Date.now())){
      setSubscriptionRequired('');
    }
    if(result?.reconciliation?.paid)notify('Payment verified. Your Hupera AI subscription is active.');
    return result;
  };

  useEffect(()=>{
    const verifySubscription=()=>{if(document.hidden)return;void refreshCashfreePayment().catch(error=>console.warn('Hupera subscription status refresh failed',error));};
    void refreshCashfreePayment().catch(error=>console.warn('Hupera initial subscription check failed',error));
    const timer=window.setInterval(verifySubscription,60000);
    document.addEventListener('visibilitychange',verifySubscription);
    return()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',verifySubscription);};
  },[]);

  useEffect(()=>{
    if(tab==='Settings'&&settings==='Payments'){
      void refreshCashfreePayment().catch(error=>notify(error instanceof Error?error.message:'Unable to load Cashfree payment status.'));
    }
  },[tab,settings]);

  useEffect(()=>{
    const onPaymentReturn=(event:Event)=>{
      const orderId=String((event as CustomEvent).detail?.orderId||'');
      delete (window as any).__huperaPendingPaymentOrderId;
      setTab('Settings');
      setSettings('Payments');
      void refreshCashfreePayment(orderId||undefined).catch(error=>notify(error instanceof Error?error.message:'Payment status could not be verified yet.'));
    };
    window.addEventListener('hupera:cashfree-return',onPaymentReturn);
    const pendingOrderId=String((window as any).__huperaPendingPaymentOrderId||'');
    if(pendingOrderId){
      delete (window as any).__huperaPendingPaymentOrderId;
      onPaymentReturn(new CustomEvent('hupera:cashfree-return',{detail:{orderId:pendingOrderId}}));
    }
    return()=>window.removeEventListener('hupera:cashfree-return',onPaymentReturn);
  },[]);


  const toggleTheme=()=>{
    const next=theme==='light'?'dark':'light';
    setTheme(next);
    try {
      localStorage.setItem('hupera-theme',next);
    } catch {
      // Theme still works for the current session if storage is unavailable.
    }
  };

  const handleLogout=async()=>{
    const deviceToken=pushTokenRef.current;
    try{
      const sessionToken=await getToken();
      if(sessionToken&&deviceToken){
        await fetch('https://hupera-ai.hatchable.site/api/mobile-push-token',{
          method:'DELETE',
          headers:{'Content-Type':'application/json',Authorization:'Bearer '+sessionToken},
          body:JSON.stringify({token:deviceToken})
        });
      }
    }catch(error){console.warn('Could not unregister Hupera push token on logout',error);}
    pushTokenRef.current='';
    window.dispatchEvent(new Event('hupera-logout'));
  };


  const refreshWorkspace=async()=>{
    if(document.hidden)return;
    if(workspaceSyncBusy.current){workspaceRefreshQueued.current=true;return;}
    workspaceSyncBusy.current=true;setDataError('');
    try{
      const [dashboard,employees,appointments,inbox,notifications]=await Promise.all([
        getHuperaResource<any>('dashboard'),getHuperaResource<any>('employees'),
        getHuperaResource<any>('appointments'),getHuperaResource<any>('inbox'),getHuperaResource<any>('notifications')
      ]);
      setUnreadNotifications(Number(notifications.unread_count||0));
      setNotifications(Array.isArray(notifications.notifications)?notifications.notifications:[]);
      const bookings=Array.isArray(appointments.appointments)?appointments.appointments:[];
      const conversations=Array.isArray(inbox.conversations)?inbox.conversations:[];
      const mapped:Chat[]=conversations.map((c:any)=>{
        const b=c.latest_booking||bookings.find((x:any)=>x.conversation_id===c.id)||{};
        const customerName=c.customer_name&&c.customer_name!=='Customer message'?c.customer_name:(b.customer_name||c.customer_phone||'Unknown customer');
        const stamp=b.starts_at?new Date(b.starts_at):null;
        const validDate=stamp&&!Number.isNaN(stamp.getTime())?stamp:null;
        return {id:String(c.id),conversationId:String(c.id),bookingId:b.id?String(b.id):undefined,
          name:customerName,phone:String(c.customer_phone||b.customer_phone||''),channel:String(c.channel||'whatsapp'),handlingMode:String(c.handling_mode||'AI'),needsAction:c.needs_action===true,priorityType:c.priority_type?String(c.priority_type):undefined,unreadCount:Number(c.unread_count||0),pendingRequestCount:Number(c.pending_booking_count||0),appointments:[],payments:[],initials:customerName.split(/\\s+/).slice(0,2).map((x:string)=>x[0]||'').join('').toUpperCase(),
          status:String(b.status||c.status||'Open').replace(/_/g,' '),
          time:c.last_message_at?new Date(c.last_message_at).toLocaleString('en-IN',{hour:'2-digit',minute:'2-digit'}):'',
          preview:c.last_message||c.subject||'No messages yet',department:b.service_name||b.title||'—',
          doctor:b.resource_name||'—',date:validDate?validDate.toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'}):'—',
          day:validDate?validDate.toLocaleDateString('en-IN',{weekday:'long'}):'',
          slot:validDate?validDate.toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}):'—',
          format:b.location||b.booking_type||'—',amount:Number(b.amount||b.total_amount||0),
          payment:b.payment_status||'—',upi:'',transactionId:b.transaction_reference||undefined,messages:[]};
      });
      setWorkspace((old:any)=>({...old,dashboard,employees:employees.employees||[],appointments:bookings}));
      setChats(old=>mapped.map(chat=>{const previous=old.find(item=>item.id===chat.id);return previous?{...chat,messages:previous.messages,appointments:previous.appointments,payments:previous.payments}:chat;}));
      const pendingPush=pendingPushConversationRef.current;
      const pendingPushId=pendingPush?.conversationId||'';
      if(pendingPush){
        let target=pendingPushId?mapped.find(chat=>chat.id===pendingPushId):undefined;
        if(!target&&pendingPush.customerName){const wanted=pendingPush.customerName.trim().toLocaleLowerCase();target=mapped.find(chat=>chat.name.trim().toLocaleLowerCase()===wanted);}
        if(target){setSelected(target.id);setMobileChatOpen(true);}
        else{setSelected('');setMobileChatOpen(false);notify(pendingPushId?'The exact conversation from this notification was not found. No other chat was opened.':'This notification did not include a conversation ID. Inbox opened without selecting another customer.');}
        pendingPushConversationRef.current=null;
      }
      const urgent=new Set(mapped.filter(c=>c.needsAction).map(c=>c.id));
      if(priorityInitialized.current&&alertsEnabled&&typeof Notification!=='undefined'&&Notification.permission==='granted'){for(const c of mapped){if(c.needsAction&&!previousPriorityIds.current.has(c.id)){new Notification(c.priorityType==='payment_confirmation'?'Payment confirmation needs attention':'New appointment request',{body:c.name+' · '+c.preview,tag:'hupera-'+c.id});const ctx=alertAudio.current;if(ctx&&ctx.state==='running'){const oscillator=ctx.createOscillator();const gain=ctx.createGain();oscillator.frequency.value=880;gain.gain.value=0.12;oscillator.connect(gain);gain.connect(ctx.destination);oscillator.start();oscillator.stop(ctx.currentTime+0.18);}}}}
      previousPriorityIds.current=urgent;priorityInitialized.current=true;
      // Never auto-open the first inbox conversation. A chat opens only after an explicit user selection or a resolved notification target.
    }catch(e){const error=e as Error&{code?:string};if(error.code==='SUBSCRIPTION_REQUIRED'){setSubscriptionRequired(error.message);setDataError('');}else setDataError(e instanceof Error?e.message:'Unable to load workspace data.');}
    finally{setDataLoading(false);workspaceSyncBusy.current=false;if(workspaceRefreshQueued.current){workspaceRefreshQueued.current=false;void refreshWorkspace();}}
  };


  const loadAvailability=async()=>{
    try{
      const data=await getHuperaResource<any>('availability');
      const schedules=Array.isArray(data.schedules)?data.schedules:[];
      const mapped:Day[]=dayNames.map((name,index)=>{
        const rows=schedules.filter((x:any)=>Number(x.day_of_week)===index+1);
        const grouped=new Map<string,any>();
        rows.forEach((x:any,i:number)=>{
          const start=String(x.start_time||'09:00').slice(0,5),end=String(x.end_time||'13:00').slice(0,5);
          const fee=Number(x.fee??x.service_price??0);
          const key=[String(x.service_id||''),start,end,fee,String(x.slot_duration_minutes||''),String(x.buffer_minutes||'')].join('|');
          let block=grouped.get(key);
          if(!block){
            block={id:Date.now()+index*100+i,department:String(x.service_name||''),doctors:[],resourceIds:[],resourceId:'',from:time12(start),to:time12(end),fee,serviceId:String(x.service_id||'')};
            grouped.set(key,block);
          }
          const resourceId=String(x.resource_id||'');
          if(resourceId&&!block.resourceIds.includes(resourceId)){
            block.resourceIds.push(resourceId);
            if(!block.resourceId)block.resourceId=resourceId;
            if(x.person_name)block.doctors.push(String(x.person_name));
          }
        });
        return {name,enabled:rows.length>0,blocks:Array.from(grouped.values())};
      });
      setDays(mapped);
      setAvailabilityItems(Array.isArray(data.items)?data.items:[]);
      const settings=data.settings||{};
      setSlot(String(settings.default_slot_duration_minutes||30));
      setBuffer(String(settings.default_buffer_minutes||0));
      setTimezone(String(settings.timezone||'Asia/Kolkata'));
      setService(String(settings.service_title||'Consultation'));
      setFormat(String(settings.meeting_format||'Phone / WhatsApp consultation'));
      setLocation(String(settings.location||''));
      setPhone(String(settings.host_notification_phone||''));
      setEmail(String(settings.host_notification_email||''));
    }catch(e){setDataError(e instanceof Error?e.message:'Unable to load saved availability.');}
  };

  const saveAvailability=async()=>{
    if(days.some(day=>day.enabled&&day.blocks.some(block=>!block.serviceId||!(Array.isArray(block.resourceIds)&&block.resourceIds.length)&&!block.resourceId))){notify('Choose a department and at least one assigned person for every working block.');return;}
    const schedules=days.flatMap((day,index)=>day.enabled?day.blocks.flatMap(block=>{
      const assigned=Array.isArray(block.resourceIds)&&block.resourceIds.length?block.resourceIds:(block.resourceId?[block.resourceId]:[]);
      return assigned.map(resourceId=>({
        day_of_week:index+1,start_time:time24(block.from),end_time:time24(block.to),
        resource_id:resourceId,service_id:block.serviceId,fee:block.fee,
        slot_duration_minutes:Number(slot),buffer_minutes:Number(buffer)
      }));
    }):[]);
    try{
      await postHuperaAction('schedule_save',{
        schedules,timezone,industry:workspace.dashboard?.organization?.industry||'other',
        service_title:service,meeting_format:format,location,
        host_notification_phone:phone,host_notification_email:email,
        default_slot_duration_minutes:Number(slot),default_buffer_minutes:Number(buffer),
        allow_sunday_bookings:days[6]?.enabled===true
      });
      notify('Availability saved to your workspace.');
      await loadAvailability();
    }catch(e){notify(e instanceof Error?e.message:'Could not save availability.');}
  };

  const loadSettings=async()=>{
    try{const data=await getHuperaResource<any>('settings');setSettingsData(data);}
    catch(e){setDataError(e instanceof Error?e.message:'Unable to load workspace settings.');}
  };

  const saveSettings=async(organization:any,preferences:any)=>{
    setSettingsSaving(true);
    try{
      const data=await postHuperaAction<any>('settings_save',{organization,preferences});
      setSettingsData((old:any)=>({...old,organization:data.organization,preferences:data.settings}));
      notify('Workspace settings saved.');
      await refreshWorkspace();
    }catch(e){notify(e instanceof Error?e.message:'Could not save settings.');}
    finally{setSettingsSaving(false);}
  };


  useEffect(()=>{
    let listener:{remove:()=>Promise<void>}|null=null;
    let active=true;
    void CapacitorApp.addListener('backButton',({canGoBack})=>{
      if(!active)return;
      const openReportMenu=document.querySelector<HTMLDetailsElement>('.report-export-menu[open]');
      if(openReportMenu){openReportMenu.open=false;return;}
      if(tab==='Inbox'&&mobileChatOpen){setMobileChatOpen(false);return;}
      if(tab==='Settings'&&settings!=='Business profile'){setSettings('Business profile');return;}
      if(tab!=='Home'){setTab('Home');setMobileChatOpen(false);return;}
      if(canGoBack){window.history.back();return;}
      void CapacitorApp.exitApp();
    }).then(value=>{listener=value;if(!active)void value.remove();});
    return()=>{active=false;if(listener)void listener.remove();};
  },[tab,mobileChatOpen,settings]);

  useEffect(()=>{void refreshWorkspace();},[]);

  useEffect(()=>{
    if(!Capacitor.isNativePlatform())return;
    void Badge.set({count:bellBadgeCount}).catch(error=>console.warn('Hupera app badge update failed',error));
  },[bellBadgeCount]);


  // Native Firebase push registration. Ably remains the foreground real-time transport.
  useEffect(()=>{
    if(!Capacitor.isNativePlatform())return;
    let cancelled=false;
    const listeners:any[]=[];
    const setup=async()=>{
      try{
        const sessionToken=await getToken();
        if(!sessionToken||cancelled)return;
        const registration=await PushNotifications.addListener('registration',async(tokenInfo)=>{
          if(cancelled||!tokenInfo?.value)return;
          pushTokenRef.current=tokenInfo.value;
          try{
            const currentSession=await getToken();
            if(!currentSession)return;
            const response=await fetch('https://hupera-ai.hatchable.site/api/mobile-push-token',{
              method:'POST',
              headers:{'Content-Type':'application/json',Authorization:'Bearer '+currentSession},
              body:JSON.stringify({token:tokenInfo.value,platform:Capacitor.getPlatform()==='ios'?'ios':'android',deviceName:Capacitor.getPlatform()==='ios'?'Hupera iOS':'Hupera Android'})
            });
            const result=await response.json().catch(()=>({}));
            if(!response.ok||result?.success!==true){
              const reason=String(result?.error||('Server rejected device registration (HTTP '+response.status+').'));
              console.warn('Hupera push token registration failed',response.status,reason);
              setPushError(reason);setPushPermission('registration_failed');setAlertsEnabled(false);
            }else{setPushError('');setPushPermission('registered');setAlertsEnabled(true);notify('This device is registered for push notifications.');}
          }catch(error){const reason=error instanceof Error?error.message:String(error);console.warn('Hupera push token registration failed',error);setPushError(reason);setPushPermission('registration_failed');setAlertsEnabled(false);}
        });
        listeners.push(registration);
        const registrationError=await PushNotifications.addListener('registrationError',error=>{
          const reason=String((error as any)?.message||(error as any)?.error||JSON.stringify(error)||'Firebase could not create a device token.');
          console.warn('Firebase push registration error',error);
          setPushError(reason);setPushPermission('registration_failed');setAlertsEnabled(false);
        });
        listeners.push(registrationError);
        const actionPerformed=await PushNotifications.addListener('pushNotificationActionPerformed',action=>{
          const data=action.notification?.data||{};
          window.dispatchEvent(new CustomEvent('hupera:push-open',{detail:{...data,notificationTitle:action.notification?.title||''}}));
        });
        listeners.push(actionPerformed);
        const localActionPerformed=await LocalNotifications.addListener('localNotificationActionPerformed',action=>{
          const data=action.notification?.extra||{};
          window.dispatchEvent(new CustomEvent('hupera:push-open',{detail:{...data,notificationTitle:action.notification?.title||''}}));
        });
        listeners.push(localActionPerformed);
        const received=await PushNotifications.addListener('pushNotificationReceived',notification=>{
          if(cancelled)return;
          void refreshWorkspace();
          if(tab==='Inbox'&&active.conversationId)void refreshActiveThread();
          if(notification?.title){
            notify(notification.title);
            void LocalNotifications.schedule({notifications:[{
              id:Math.floor(Date.now()%2147483000),
              title:notification.title,
              body:notification.body||'Open Hupera to view the update',
              channelId:'hupera_messages',
              sound:'default',
              extra:notification.data||{}
            }]});
          }
        });
        listeners.push(received);
        const appStateListener=await CapacitorApp.addListener('appStateChange',async({isActive})=>{
          if(!isActive||cancelled)return;
          try{
            const resumedPermission=await PushNotifications.checkPermissions();
            setPushPermission(resumedPermission.receive);
            if(resumedPermission.receive==='granted'){setPushError('');await PushNotifications.register();}
          }catch(error){console.warn('Hupera push re-registration on app resume failed',error);setPushPermission('registration_failed');}
        });
        listeners.push(appStateListener);
        let permission=await PushNotifications.checkPermissions();
        setPushPermission(permission.receive);
        if(cancelled||permission.receive!=='granted')return;
        setAlertsEnabled(true);
        await PushNotifications.createChannel({
          id:'hupera_messages',
          name:'Hupera messages',
          description:'WhatsApp messages, appointment and payment updates',
          importance:5,
          visibility:1,
          sound:'default',
          vibration:true
        });
        let localPermission=await LocalNotifications.checkPermissions();
        if(localPermission.display!=='granted')localPermission=await LocalNotifications.requestPermissions();
        await LocalNotifications.createChannel({
          id:'hupera_messages',
          name:'Hupera messages',
          description:'WhatsApp messages, appointment and payment updates',
          importance:5,
          visibility:1,
          sound:'default',
          vibration:true
        });
        await PushNotifications.register();
      }catch(error){
        console.warn('Hupera native notifications could not start',error);
      }
    };
    void setup();
    return()=>{
      cancelled=true;
      listeners.forEach(listener=>{try{void listener.remove();}catch{}});
    };
  },[]);

  // Every operational push opens the Inbox; select the exact conversation only after it is loaded.
  useEffect(()=>{
    const open=(event:Event)=>{
      const raw=(event as CustomEvent).detail||{};
      const data=raw.data&&typeof raw.data==='object'?raw.data:raw;
      delete (window as any).__huperaPendingPush;
      const conversationId=String(data.conversationId||data.conversation_id||data.chatId||data.chat_id||data.thread_id||'').trim();
      const customerName=String(data.customerName||data.customer_name||data.sender_name||data.notificationTitle||'').trim();
      setTab('Inbox');
      setSearch('');
      setShowNotifications(false);
      setMobileChatOpen(false);
      pendingPushConversationRef.current={conversationId,customerName};
      void refreshWorkspace();
    };
    window.addEventListener('hupera:push-open',open);
    const pending=(window as any).__huperaPendingPush;
    if(pending){delete (window as any).__huperaPendingPush;open(new CustomEvent('hupera:push-open',{detail:pending}));}
    return()=>window.removeEventListener('hupera:push-open',open);
  },[]);

  useEffect(()=>{if(tab==='Appointment')void loadAvailability();if(tab==='Settings')void loadSettings();},[tab]);

  useEffect(()=>{
    let cancelled=false;
    getHuperaResource<any>('reports',{days:period.replace(' days','')})
      .then(reports=>{if(!cancelled)setWorkspace((old:any)=>({...old,reports}));})
      .catch(error=>{if(!cancelled)setDataError(error instanceof Error?error.message:'Unable to load reports.');});
    return ()=>{cancelled=true;};
  },[period]);


  // Workspace state is refreshed by Ably events; no interval polling.

  useEffect(()=>{
    if(!active.conversationId||tab!=='Inbox')return;
    let cancelled=false;
    const loadThread=()=>getHuperaResource<any>('thread',{conversation_id:active.conversationId}).then((data)=>{
      if(cancelled)return;
      const messages=(data.messages||[]).map((m:any)=>({
        id:String(m.id||''),from:m.sender_type==='customer'?'customer':(m.sender_type==='human'||m.sender_type==='business')?'human':m.sender_type==='system'?'system':'ai',
        text:String(m.content||''),type:String(m.message_type||'text'),metadata:m.metadata,createdAt:String(m.created_at||''),time:m.created_at?new Date(m.created_at).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}):''
      } as Msg));
      setChats(old=>old.map(c=>c.id===active.id?{...c,messages,appointments:Array.isArray(data.appointments)?data.appointments:[],payments:Array.isArray(data.payments)?data.payments:[],handlingMode:String(data.conversation?.handling_mode||c.handlingMode),needsAction:data.conversation?.needs_action===true,unreadCount:Number(data.conversation?.unread_count||0)}:c));
    }).catch(e=>{if(!cancelled)setDataError(e instanceof Error?e.message:'Unable to load conversation.');});
    void loadThread();
    return ()=>{cancelled=true;};
  },[active.conversationId,tab]);

  const enableAlerts=async()=>{
    if(Capacitor.isNativePlatform()){
      try{
        let permission=await PushNotifications.checkPermissions();
        if(permission.receive!=='granted')permission=await PushNotifications.requestPermissions();
        setPushPermission(permission.receive);
        if(permission.receive!=='granted'){setAlertsEnabled(false);setPushPermission(permission.receive);notify('Allow notifications for Hupera in Android settings, then try again.');return;}
        const sessionToken=await getToken();
        if(!sessionToken){setAlertsEnabled(false);setPushError('Your Hupera session is missing. Sign out and sign in again.');setPushPermission('registration_failed');notify('Please sign in again before registering this device.');return;}
        setPushError('');setPushPermission('granted');
        await PushNotifications.createChannel({id:'hupera_messages',name:'Hupera messages',description:'WhatsApp messages, appointment and payment updates',importance:5,visibility:1,sound:'default',vibration:true});
        let localPermission=await LocalNotifications.checkPermissions();
        if(localPermission.display!=='granted')localPermission=await LocalNotifications.requestPermissions();
        if(localPermission.display!=='granted'){setAlertsEnabled(false);notify('Android notification permission is required to show alerts.');return;}
        await LocalNotifications.createChannel({id:'hupera_messages',name:'Hupera messages',description:'WhatsApp messages, appointment and payment updates',importance:5,visibility:1,sound:'default',vibration:true});
        await PushNotifications.register();
        setAlertsEnabled(false);
        setPushPermission('granted');
        notify('Permission allowed. Waiting for Firebase device registration…');
      }catch(error){const reason=error instanceof Error?error.message:String(error);console.warn('Hupera Android notification permission failed',error);setPushError(reason);setPushPermission('registration_failed');setAlertsEnabled(false);notify('Could not start Firebase registration: '+reason.slice(0,100));}
      return;
    }
    if(typeof Notification==='undefined'){setPushPermission('unsupported');notify('Notifications are not supported in this browser.');return;}
    const permission=await Notification.requestPermission();
    setPushPermission(permission);
    setAlertsEnabled(permission==='granted');
    if(permission==='granted'&&typeof AudioContext!=='undefined'){try{const ctx=new AudioContext();await ctx.resume();alertAudio.current=ctx;}catch{}}
    notify(permission==='granted'?'Inbox notifications and sound alerts enabled.':'Notification permission was not granted.');
  };

  const refreshActiveThread=async()=>{
    if(!active.conversationId||threadSyncBusy.current)return;
    threadSyncBusy.current=true;
    try{
      const data=await getHuperaResource<any>('thread',{conversation_id:active.conversationId});
      const messages=(data.messages||[]).map((m:any)=>({
        id:String(m.id||''),from:m.sender_type==='customer'?'customer':(m.sender_type==='human'||m.sender_type==='business')?'human':m.sender_type==='system'?'system':'ai',
        text:String(m.content||''),type:String(m.message_type||'text'),metadata:m.metadata,
        createdAt:String(m.created_at||''),time:m.created_at?new Date(m.created_at).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}):''
      } as Msg));
      setChats(old=>old.map(c=>c.id===active.id?{...c,messages,appointments:Array.isArray(data.appointments)?data.appointments:[],payments:Array.isArray(data.payments)?data.payments:[],handlingMode:String(data.conversation?.handling_mode||c.handlingMode),needsAction:data.conversation?.needs_action===true,unreadCount:Number(data.conversation?.unread_count||0)}:c));
    }catch(error){console.warn('Hupera active chat refresh failed',error);}
    finally{threadSyncBusy.current=false;}
  };

  useEffect(()=>{
    let disposed=false;
    let realtime:any=null;
    let channel:any=null;
    let retryHandle:number|undefined;
    const connect=async()=>{
      try{
        const sessionToken=await getToken();
        if(!sessionToken||disposed)return;
        const Ably=(window as any).Ably;
        if(!Ably?.Realtime)throw new Error('Realtime library did not load. Check your internet connection.');
        const authUrl='https://hupera-ai.hatchable.site/api/realtime-token';
        const authResponse=await fetch(authUrl,{method:'GET',headers:{Authorization:'Bearer '+sessionToken}});
        const tokenDetails=await authResponse.json().catch(()=>({}));
        if(!authResponse.ok||!tokenDetails.token||!tokenDetails.channel)throw new Error(tokenDetails.error||'Secure realtime authentication failed.');
        if(disposed)return;
        realtime=new Ably.Realtime({
          tokenDetails,
          authUrl,
          authMethod:'GET',
          authHeaders:{Authorization:'Bearer '+sessionToken},
          autoConnect:true,
          disconnectedRetryTimeout:5000,
          suspendedRetryTimeout:10000
        });
        channel=realtime.channels.get(tokenDetails.channel);
        channel.subscribe((message:any)=>{
          if(disposed)return;
          const eventName=String(message?.name||'');
          if(!['message.created','conversation.updated','appointment.created','appointment.updated','payment.updated','availability.updated','profile.updated'].includes(eventName))return;
          void refreshWorkspace();
          if(eventName==='payment.updated')window.dispatchEvent(new CustomEvent('hupera:payment-settings-updated'));
          if(eventName==='availability.updated'&&tab==='Appointment')void loadAvailability();
          if(tab==='Inbox'&&active.conversationId)void refreshActiveThread();
        });
        realtime.connection.on('connected',()=>{if(!disposed){setDataError('');void refreshWorkspace();if(tab==='Inbox'&&active.conversationId)void refreshActiveThread();}});
        realtime.connection.on('disconnected',()=>{if(!disposed)console.info('Hupera realtime disconnected; background inbox sync remains active.');});
        realtime.connection.on('failed',()=>{if(disposed)return;console.warn('Hupera realtime entered failed state; retrying while polling remains active.');setDataError('');if(retryHandle!==undefined)window.clearTimeout(retryHandle);retryHandle=window.setTimeout(()=>{if(disposed)return;try{channel?.unsubscribe();}catch{}try{realtime?.close();}catch{}channel=null;realtime=null;void connect();},10000);});
      }catch(error){
        if(!disposed){
          console.warn('Hupera realtime setup could not complete; retrying while automatic sync remains active.',error);
          try{channel?.unsubscribe();}catch{}
          try{realtime?.close();}catch{}
          channel=null;realtime=null;
          if(retryHandle!==undefined)window.clearTimeout(retryHandle);
          retryHandle=window.setTimeout(()=>{if(!disposed)void connect();},10000);
        }
      }
    };
    void connect();
    return ()=>{
      disposed=true;
      if(retryHandle!==undefined)window.clearTimeout(retryHandle);
      try{channel?.unsubscribe();}catch{}
      try{realtime?.close();}catch{}
    };
  },[tab,active.conversationId]);

  // Refresh workspace summaries at a measured interval; Ably events still trigger immediate updates.
  useEffect(()=>{
    const syncVisibleWorkspace=()=>{
      if(document.hidden)return;
      void refreshWorkspace();
    };
    const timer=window.setInterval(syncVisibleWorkspace,30000);
    document.addEventListener('visibilitychange',syncVisibleWorkspace);
    return()=>{
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange',syncVisibleWorkspace);
    };
  },[tab]);

  // Keep the selected conversation near-live even when the realtime socket is interrupted.
  useEffect(()=>{
    if(tab!=='Inbox'||!active.conversationId)return;
    const syncActiveThread=()=>{if(!document.hidden)void refreshActiveThread();};
    const timer=window.setInterval(syncActiveThread,5000);
    document.addEventListener('visibilitychange',syncActiveThread);
    return()=>{
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange',syncActiveThread);
    };
  },[tab,active.conversationId]);

  // Keep appointment availability in sync with website-side schedule edits.
  useEffect(()=>{
    if(tab!=='Appointment')return;
    const syncAvailability=()=>{if(!document.hidden)void loadAvailability();};
    const timer=window.setInterval(syncAvailability,15000);
    document.addEventListener('visibilitychange',syncAvailability);
    return()=>{
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange',syncAvailability);
    };
  },[tab]);

  const updateBookingStatus=async(bookingId:string,status:'confirmed'|'cancelled'|'rescheduled')=>{
    if(!bookingId){notify('This request is not linked to a booking record.');return;}
    if(status==='rescheduled'){
      const booking=active.appointments.find((item:any)=>String(item.id)===String(bookingId));
      const current=new Date(booking?.starts_at||Date.now()+86400000);
      const pad=(value:number)=>String(value).padStart(2,'0');
      setRescheduleBooking({id:bookingId});
      setRescheduleDate(current.getFullYear()+'-'+pad(current.getMonth()+1)+'-'+pad(current.getDate()));
      setRescheduleTime(pad(current.getHours())+':'+pad(current.getMinutes()));
      return;
    }
    if(status==='cancelled'&&!window.confirm('Cancel this appointment?'))return;
    try{
      await postHuperaAction('booking_status',{booking_id:bookingId,status});
      notify('Appointment '+status+'.');
      await refreshWorkspace();
      await refreshActiveThread();
    }catch(e){notify(e instanceof Error?e.message:'Could not update appointment.');}
  };

  const submitReschedule=async()=>{
    if(!rescheduleBooking?.id||!rescheduleDate||!rescheduleTime){notify('Choose both a date and time.');return;}
    const parsed=new Date(rescheduleDate+'T'+rescheduleTime);
    if(!Number.isFinite(parsed.getTime())||parsed<=new Date()){notify('Choose a valid future date and time.');return;}
    setRescheduleSaving(true);
    try{
      await postHuperaAction('booking_status',{booking_id:String(rescheduleBooking.id),status:'rescheduled',starts_at:parsed.toISOString()});
      setRescheduleBooking(null);
      notify('Appointment rescheduled.');
      await refreshWorkspace();
      await refreshActiveThread();
    }catch(error){notify(error instanceof Error?error.message:'Could not reschedule appointment.');}
    finally{setRescheduleSaving(false);}
  };

  const reviewPayment=async(bookingId:string,decision:'received'|'not_received')=>{
    if(!bookingId){notify('This payment request is not linked to a booking.');return;}
    const note=decision==='not_received'?(window.prompt('Optional reason (for audit history):')||''):'';
    try{
      await postHuperaAction('payment_review',{booking_id:bookingId,decision,note});
      notify(decision==='received'?'Payment marked as received.':'Payment marked as not received.');
      await refreshWorkspace();
      await refreshActiveThread();
    }catch(e){notify(e instanceof Error?e.message:'Could not review payment.');}
  };

  const updateDay=(i:number,p:Partial<Day>)=>setDays(old=>old.map((d,n)=>n===i?{...d,...p}:d));
  const updateBlock=(di:number,id:number,p:Partial<Block>)=>setDays(old=>old.map((d,i)=>i===di?{...d,blocks:d.blocks.map(b=>b.id===id?{...b,...p}:b)}:d));

  const nav=[['Home',Home],['Inbox',MessageCircle],['Appointment',CalendarDays],['Reports',Activity],['Settings',Settings]] as const;
  const businessName=String(workspace.dashboard?.organization?.name||'').trim();
  const hour=new Date().getHours();
  const greeting=hour<12?'Good morning':hour<17?'Good afternoon':'Good evening';

  return (
    <div className={`app-shell ${theme==='dark'?'dark-theme':''}`}>
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><Bot size={22}/></div><div><b>Hupera <span>AI</span></b><small>CLIENT WORKSPACE</small></div></div>
        <div className="workspace-switch"><div className="hospital-icon"><Stethoscope size={17}/></div><div><b>{workspace.dashboard?.organization?.name||'Hupera Workspace'}</b><small>Business account</small></div><ChevronDown size={15}/></div>
        <div className="nav-label">WORKSPACE</div>
        {nav.map(([n,I])=><button key={n} className={'side-link '+(tab===n?'selected':'')} onClick={()=>{setTab(n);setSearch('');setMobileChatOpen(false);}}><I size={17}/><span>{n}</span>{n==='Inbox'&&pendingReviewCount>0&&<i className="nav-count">{pendingReviewCount>99?'99+':pendingReviewCount}</i>}</button>)}
        <div className="sidebar-bottom"><i className="online-dot"/> <span>AI workforce operational</span><small>Live inbox · backend connected</small></div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="mobile-brand"><div className="brand-mark"><Bot size={20}/></div><b>Hupera <span>AI</span></b></div>
          <div className="top-actions">
            <div className="notification-wrap">
              <button className="icon-btn notification-bell" onClick={()=>setShowNotifications(value=>!value)} aria-label={'Open notifications, '+bellBadgeCount+' unread or pending'} aria-expanded={showNotifications}><Bell size={18}/>{bellBadgeCount>0&&<i className="top-badge">{bellBadgeCount>99?'99+':bellBadgeCount}</i>}</button>
              {showNotifications&&<div className="notification-panel">
                <div className="notification-panel-head"><b>Notifications</b><button type="button" onClick={async()=>{try{await postHuperaAction('notifications_mark_all_read',{});setUnreadNotifications(0);setNotifications(old=>old.map(item=>({...item,is_read:true})));}catch(error){console.warn('Could not mark notifications read',error);}}}>Mark all read</button></div>
                <div className="notification-items">{notifications.length?notifications.map((item:any)=><button type="button" key={item.id} className={'notification-item '+(!item.is_read?'unread':'')} onClick={async()=>{try{await postHuperaAction('notification_read',{notification_id:item.id});}catch(error){console.warn('Could not mark notification read',error);}setNotifications(old=>old.map(value=>value.id===item.id?{...value,is_read:true}:value));setUnreadNotifications(value=>Math.max(0,value-(item.is_read?0:1)));setShowNotifications(false);setTab('Inbox');setShowNotifications(false);if(item.conversation_id){pendingPushConversationRef.current={conversationId:String(item.conversation_id),customerName:String(item.customer_name||item.sender_name||item.title||'').replace(/^New WhatsApp message$/i,'').trim()};setSelected('');setMobileChatOpen(false);void refreshWorkspace();}else{setMobileChatOpen(false);void refreshWorkspace();}}}><i className="notification-dot"/><span><b>{item.title}</b><small>{item.body}</small><time>{item.created_at?new Date(item.created_at).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):''}</time></span></button>):<div className="notification-empty">No notifications yet.</div>}</div>
              </div>}
            </div>
            <button className="icon-btn" onClick={toggleTheme} aria-label={theme==='light'?'Switch to dark mode':'Switch to light mode'} title={theme==='light'?'Dark mode':'Light mode'}>
              {theme==='light'?<Moon size={19}/>:<Sun size={19}/>}
            </button>
            <input ref={profilePhotoInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={async event=>{const file=event.target.files?.[0];event.target.value='';if(!file)return;if(file.size>9000000){notify('Choose a profile image smaller than 9 MB.');return;}if(!['image/png','image/jpeg','image/webp'].includes(file.type)){notify('Use a PNG, JPG or WebP profile image.');return;}setProfilePhotoBusy(true);try{const bitmap=await createImageBitmap(file);const scale=Math.min(1,512/Math.max(bitmap.width,bitmap.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const context=canvas.getContext('2d');if(!context)throw new Error('Could not prepare the selected profile image.');context.fillStyle='#ffffff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();const dataUrl=canvas.toDataURL('image/jpeg',0.78);if(dataUrl.length>500000)throw new Error('This photo could not be compressed enough. Choose a smaller image.');const result=await postHuperaAction<any>('settings_save',{organization:{profile_image_url:dataUrl},preferences:{}});const savedImage=String(result?.organization?.profile_image_url||'');if(result?.success!==true||!savedImage)throw new Error(result?.error||'The server did not confirm the profile photo update.');setSettingsData((old:any)=>({...old,organization:{...old?.organization,profile_image_url:savedImage}}));setWorkspace((old:any)=>({...old,dashboard:old.dashboard?{...old.dashboard,organization:{...old.dashboard.organization,profile_image_url:savedImage}}:old.dashboard}));notify('Profile photo updated and synced with your workspace.');void refreshWorkspace();}catch(error){notify(error instanceof Error?error.message:'Could not update profile picture.');}finally{setProfilePhotoBusy(false);}}}/>
            <button type="button" className="profile profile-avatar-trigger" onClick={()=>profilePhotoInput.current?.click()} title="Upload profile picture" aria-label="Upload profile picture" disabled={profilePhotoBusy}><span className="profile-avatar">{(settingsData?.organization?.profile_image_url||workspace.dashboard?.organization?.profile_image_url)?<img src={settingsData?.organization?.profile_image_url||workspace.dashboard?.organization?.profile_image_url} alt="Workspace profile"/>:(businessName||'H').slice(0,1).toUpperCase()}</span><span className="profile-label"><b>{profilePhotoBusy?'Saving photo…':businessName||'Hupera workspace'}</b><small>PROFILE</small></span></button>
          </div>
        </header>

        <main className="content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">{workspace.dashboard?.organization?.name||'HUPERA WORKSPACE'} <span>/</span> {tab.toUpperCase()}</div>
              <h1>{tab==='Home'?greeting+(businessName?', '+businessName:''):tab==='Appointment'?'Availability & hours':tab==='Inbox'?'AI Inbox & WhatsApp Chats':tab==='Reports'?'Reports & analytics':'Settings'}</h1>
              <p>{tab==='Home'?'Here’s what’s happening with your business today.':tab==='Appointment'?'Set timing defaults once, then define one or more working blocks for each day.':tab==='Inbox'?'Complete appointment details, chat history & manual payment verification':tab==='Reports'?'Track appointments, revenue, customers and AI performance.':'Manage your hospital workspace and connected services.'}</p>
            </div>
            {tab==='Home'&&<div className="date-chip"><CalendarDays size={15}/> {new Date().toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short',year:'numeric'})}</div>}
          </div>

          <div className="demo-strip"><span className="demo-indicator"/><div><b>{dataLoading?'Loading workspace':'Live workspace data'}</b><span>{dataError||'Automatically syncing with your signed-in Hupera workspace.'}</span></div></div>

          {tab==='Home'&&<>
            <div className="section-title"><h2>Today at a glance</h2><button onClick={()=>setTab('Reports')}>View reports <ArrowUpRight size={14}/></button></div>
            <div className="stats-grid">
              <Metric icon={CalendarDays} label="Today's appointments" value={String(workspace.dashboard?.today_appointments?.total??0)} change="Live" detail="today"/>
              <Metric icon={Clock3} label="Appointment pending" value={String(workspace.dashboard?.counts?.pending_appointments??0)} change="Live" detail="pending appointments"/>
              <Metric icon={CalendarCheck} label="Appointments" value={String(workspace.dashboard?.counts?.appointments??0)} change="Live" detail="workspace total"/>
              <Metric icon={MessageCircle} label="Conversations" value={String(workspace.dashboard?.counts?.conversations??0)} change="Live" detail="workspace total"/>
            </div>
            <div className="stats-grid home-secondary-metrics">
              <Metric icon={CheckCircle2} label="Completed today" value={String((workspace.appointments||[]).filter((b:any)=>b.starts_at&&new Date(b.starts_at).toDateString()===new Date().toDateString()&&String(b.status||'').toLowerCase()==='completed').length)} change="Live" detail="completed appointments"/>
              <Metric icon={Bot} label="AI response share" value={String((()=>{const ai=Number(workspace.reports?.ai_responses?.total||0),human=Number(workspace.reports?.messages?.human_replies||0);return ai+human?Math.round(ai/(ai+human)*100):0;})())+'%'} change="Live" detail="AI replies / AI + staff replies"/>
            </div>
            <div className="home-grid">
              <section className="panel">
                <div className="section-title inside"><h2>Upcoming appointments</h2><button onClick={()=>setTab('Inbox')}>Open inbox <ChevronRight size={14}/></button></div>
                {(workspace.appointments||[]).filter((b:any)=>b.starts_at&&new Date(b.starts_at)>=new Date()&&!['cancelled','declined'].includes(String(b.status||'').toLowerCase())).sort((a:any,b:any)=>new Date(a.starts_at).getTime()-new Date(b.starts_at).getTime()).slice(0,5).map((b:any)=><div className="mini-booking" key={b.id} role={b.conversation_id?'button':undefined} tabIndex={b.conversation_id?0:undefined} onClick={()=>{if(b.conversation_id){setSelected(String(b.conversation_id));setTab('Inbox');setMobileChatOpen(true);}}}><span className="avatar violet">{String(b.customer_name||'C').split(' ').map((x:string)=>x[0]).join('').slice(0,2)}</span><span className="mini-booking-info"><b>{b.customer_name||'Customer'}</b><small>{[b.service_name||b.title,b.resource_name].filter(Boolean).join(' · ')||'Appointment'}</small></span><b className="booking-time">{b.starts_at?new Date(b.starts_at).toLocaleString('en-IN',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'—'}</b></div>)}{!dataLoading&&(workspace.appointments||[]).filter((b:any)=>b.starts_at&&new Date(b.starts_at)>=new Date()&&!['cancelled','declined'].includes(String(b.status||'').toLowerCase())).length===0&&<p className="muted-copy">No appointments scheduled for today.</p>}
              </section>
            </div>
          </>}

          {tab==='Inbox'&&<>
            <section className={'inbox-panel '+(mobileChatOpen?'mobile-chat-open':'')}>
              <aside className="inbox-list">
                <div className="inbox-list-head"><div><h2>AI Inbox Conversations</h2><small>● Live · instant realtime updates</small></div><button className="outline-button" onClick={enableAlerts}>Enable alerts</button></div>
                <div className="search-field"><Search size={15}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search customer chats..."/></div>
                <div className="inbox-chat-list">{filtered.map(c=><button className={'chat-row '+(active.id===c.id?'chosen ':'')+(c.needsAction?'priority-chat':'')+((c.unreadCount>0||(c.pendingRequestCount??0)>0||c.needsAction)?' has-unread':'')} key={c.id} onClick={()=>{setSelected(c.id);setMobileChatOpen(true);}}><span className="avatar violet">{c.initials}</span><span className="chat-copy"><span className="between"><b>{c.name}</b><small>{c.time}</small></span><p>{c.preview}</p><span className="chat-status">{c.status}</span>{c.needsAction&&<span className="priority-badge">{c.priorityType==='payment_confirmation'?'Payment needs action':'New appointment request'}</span>}{c.unreadCount>0&&!c.needsAction&&<span className="new-message-badge">New message</span>}{(c.pendingRequestCount??0)>0&&!c.needsAction&&<span className="new-message-badge">{c.pendingRequestCount??0} new appointment{c.pendingRequestCount===1?'':'s'}</span>}</span>{c.unreadCount>0&&<i className="unread-count">{c.unreadCount}</i>}</button>)}{filtered.length===0&&<div className="empty-block">{search?'No conversations match your search.':'No conversations have arrived yet.'}</div>}</div>
              </aside>
              <section className="chat-detail">
                <div className="chat-detail-head"><button type="button" className="mobile-chat-back" onClick={()=>setMobileChatOpen(false)}><ChevronRight size={18}/> Back to inbox</button><span className="avatar violet">{active.initials}</span><span className="chat-person"><b>{active.name}</b><small>{active.channel.toLowerCase().includes('whatsapp')?'WhatsApp':active.channel} · {active.phone||'Phone not available'} · {active.status}</small></span><button className="outline-button" onClick={async()=>{try{await postHuperaAction('conversation_mode',{conversation_id:active.conversationId,mode:human?'AI':'Human'});notify(human?'AI agent resumed for this chat.':'You have taken over this chat. AI replies are paused.');setChats(old=>old.map(c=>c.id===active.id?{...c,handlingMode:human?'AI':'Human',needsAction:false,unreadCount:0}:c));}catch(e){notify(e instanceof Error?e.message:'Could not change conversation mode.');}}}>{human?'🤖 Resume AI Agent':'🤖 AI Active — Click to Take Over'}</button></div>
                <div className="chat-history-head"><div><h3>Complete conversation history</h3><small>{active.messages.length} messages · oldest to newest</small></div><span className="mode-pill">{human?'Human takeover active':'AI agent active'}</span></div>
                <div className="chat-thread" ref={chatThreadRef} onScroll={handleChatThreadScroll}>{[
                  ...(active.appointments||[]).map((item:any)=>({kind:'appointment',item,at:item.created_at||item.starts_at||''})),
                  ...(active.appointments||[]).filter((item:any)=>item.payment_confirmation_requested_at||['reported','awaiting_confirmation','declined'].includes(String(item.payment_status||'').toLowerCase())||!!item.payment_reference).map((item:any)=>({kind:'payment_review',item,at:item.payment_confirmation_requested_at||item.created_at||''})),
                  ...(active.payments||[]).map((item:any)=>({kind:'payment_order',item,at:item.created_at||''})),
                  ...(active.messages||[]).map((item:any,index:number)=>({kind:'message',item,index,at:item.createdAt||item.time||''}))
                ].sort((a:any,b:any)=>new Date(a.at||0).getTime()-new Date(b.at||0).getTime()).reduce((items:any[],entry:any)=>{
                   const date=entry.at?new Date(entry.at):null;
                   if(date&&!Number.isNaN(date.getTime())){
                     const dateKey=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
                     if(!items.length||items[items.length-1].dateKey!==dateKey){
                       const today=new Date(),yesterday=new Date(today);yesterday.setDate(today.getDate()-1);
                       const keyOf=(value:Date)=>[value.getFullYear(),String(value.getMonth()+1).padStart(2,'0'),String(value.getDate()).padStart(2,'0')].join('-');
                       const label=dateKey===keyOf(today)?'Today':dateKey===keyOf(yesterday)?'Yesterday':date.toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
                       items.push({kind:'day-divider',key:'day-'+dateKey,label,dateKey});
                     }
                     items.push({...entry,dateKey});
                   }else items.push(entry);
                   return items;
                 },[] as any[]).map((entry:any)=>{
                   if(entry.kind==='day-divider')return <div className="chat-day-divider" key={entry.key}><span>{entry.label}</span></div>;
                  if(entry.kind==='appointment'){
                    const b=entry.item;const status=String(b.status||'pending').toLowerCase();const locked=['confirmed','rescheduled','cancelled','completed','deleted'].includes(status);const bookingAudit=(active.messages||[]).filter((m:any)=>m.type==='appointment_status'&&m.metadata?.booking_id===b.id).slice(-1)[0];
                    return <div className="message-wrap system" key={'appointment-'+b.id}><article className={'appointment-request '+(!locked?'priority-action-card':'')}><div className="request-heading"><CalendarCheck size={17}/><b>Appointment request</b><span className={'status-badge '+(status==='confirmed'?'ok':'neutral')}>{status.replace(/_/g,' ')}</span></div><div className="request-details"><span>Service</span><b>{b.service_name||b.title||'Appointment'}</b></div><div className="request-details"><span>Date & time</span><b>{b.starts_at?new Date(b.starts_at).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'}):'Awaiting slot selection'}</b></div><div className="request-details"><span>Assigned person</span><b>{b.resource_name||'Not assigned'}</b></div><div className="request-details"><span>Amount</span><b>{new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(Number(b.amount||0))}</b></div><div className="request-details"><span>Reference</span><b>{b.reference_code||'—'}</b></div>{locked?<div className="action-audit"><CheckCircle2 size={14}/> {status==='confirmed'?'Confirmed':status==='cancelled'?'Cancelled':status==='completed'?'Completed':'Closed'} · {bookingAudit?'Updated by '+String(bookingAudit.metadata?.actor_user_id||'workspace staff')+' · '+bookingAudit.time:(b.updated_at?new Date(b.updated_at).toLocaleString('en-IN'):'Saved in workspace')}</div>:<div className="appointment-actions"><button type="button" className="primary-button" onClick={()=>void updateBookingStatus(String(b.id),'confirmed')}><Check size={14}/> Confirm Booking</button><button type="button" className="outline-button" onClick={event=>{event.preventDefault();event.stopPropagation();void updateBookingStatus(String(b.id),'rescheduled');}}><RefreshCw size={14}/> Reschedule</button><button type="button" className="danger-button" onClick={()=>void updateBookingStatus(String(b.id),'cancelled')}><X size={14}/> Cancel</button></div>}</article></div>;
                  }
                  if(entry.kind==='payment_review'){
                    const b=entry.item;const paymentStatus=String(b.payment_status||'pending').toLowerCase();const settled=['paid','succeeded','completed'].includes(paymentStatus);const declined=paymentStatus==='declined';const paymentAudit=(active.messages||[]).filter((m:any)=>m.type==='payment_status'&&m.metadata?.booking_id===b.id).slice(-1)[0];
                    return <div className="message-wrap system" key={'payment-review-'+b.id}><article className={'appointment-request payment-request-card '+(!settled&&!declined?'priority-action-card':'')}><div className="request-heading"><CreditCard size={17}/><b>Payment confirmation request</b><span className={'status-badge '+(settled?'ok':declined?'warning':'neutral')}>{settled?'received':declined?'not received':paymentStatus}</span></div><div className="request-details"><span>Appointment</span><b>{b.reference_code||b.title||'Appointment'}</b></div><div className="request-details"><span>Amount</span><b>{new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(Number(b.amount||0))}</b></div><div className="request-details"><span>Reference / UTR</span><b>{b.payment_reference||'Not supplied'}</b></div>{settled||declined?<div className="action-audit"><CheckCircle2 size={14}/> {settled?'Payment received':'Payment not received'} · {paymentAudit?'Reviewed by '+String(paymentAudit.metadata?.actor_user_id||'workspace staff')+' · '+paymentAudit.time:(b.payment_reviewed_at?new Date(b.payment_reviewed_at).toLocaleString('en-IN'):'Review saved')}</div>:<div className="appointment-actions"><button className="primary-button" onClick={()=>void reviewPayment(String(b.id),'received')}>Receive Payment</button><button className="danger-button" onClick={()=>void reviewPayment(String(b.id),'not_received')}>Payment Not Received</button></div>}</article></div>;
                  }
                  if(entry.kind==='payment_order'){
                    const p=entry.item;const booking=(active.appointments||[]).find((x:any)=>x.id===p.booking_id);const paymentState=String(booking?.payment_status||p.status||'pending').toLowerCase();const paid=['paid','succeeded','completed'].includes(paymentState);const declined=paymentState==='declined';
                    return <div className="message-wrap system" key={'payment-order-'+p.id}><article className={'appointment-request payment-request-card '+(!paid&&!declined?'priority-action-card':'')}><div className="request-heading"><CreditCard size={17}/><b>Payment request</b><span className={'status-badge '+(paid?'ok':'neutral')}>{paid?'received':declined?'not received':String(p.status||'pending')}</span></div><div className="request-details"><span>Amount</span><b>{new Intl.NumberFormat('en-IN',{style:'currency',currency:p.currency||'INR'}).format(Number(p.amount||0))}</b></div><div className="request-details"><span>Payment type</span><b>{p.payment_kind||'Appointment payment'}</b></div><div className="request-details"><span>Provider</span><b>{p.provider||'—'}</b></div>{p.payment_link_url&&<p><a href={p.payment_link_url} target="_blank" rel="noreferrer">Open payment link</a></p>}{booking&&!paid&&!declined&&<div className="appointment-actions"><button className="primary-button" onClick={()=>void reviewPayment(String(booking.id),'received')}>Receive Payment</button><button className="danger-button" onClick={()=>void reviewPayment(String(booking.id),'not_received')}>Payment Not Received</button></div>}</article></div>;
                  }
                  const m=entry.item;
                  if(m.type==='appointment_request')return <div key={m.id||entry.index} className="message-wrap customer"><article className="appointment-request priority-action-card"><div className="request-heading"><CalendarCheck size={17}/><b>New appointment request</b></div><p>{m.text}</p><small className="message-time">{m.time}</small></article></div>;
                  if(m.type==='payment_confirmation')return <div key={m.id||entry.index} className="message-wrap customer"><article className="appointment-request payment-request-card priority-action-card"><div className="request-heading"><CreditCard size={17}/><b>Payment confirmation request</b></div><p>{m.text}</p><small className="message-time">{m.time}</small></article></div>;
                  return <div key={m.id||entry.index} className={'message-wrap '+m.from}><div className={'message '+(m.from==='customer'?'received':m.from==='system'?'system-message':'sent')}><small className="sender">{m.from==='customer'?'Customer':m.from==='ai'?'Hupera AI':m.from==='human'?'Team member':'System update'}</small>{m.text}<small className="message-time">{m.time}</small></div></div>;
                })}</div>
                {pendingChatMessages>0&&<button type="button" className="chat-jump-button" onClick={jumpToLatestChatMessage} aria-label={'Jump to latest message, '+pendingChatMessages+' new messages'}><ChevronDown size={19}/><span>{pendingChatMessages>99?'99+':pendingChatMessages}</span></button>}
                <div className="chat-quick-actions"><small>Messages are sent through the connected channel. AI automation is {human?'paused for this chat':'active for this chat'}.</small></div>
                <form className={"reply-box "+(!human?"reply-box-locked":"reply-box-enabled")} onSubmit={async e=>{e.preventDefault();if(!human||!reply.trim()||!active.conversationId)return;chatNearBottomRef.current=true;setPendingChatMessages(0);try{await postHuperaAction('reply',{conversation_id:active.conversationId,message:reply.trim()});setReply('');notify('Message sent.');const data=await getHuperaResource<any>('thread',{conversation_id:active.conversationId});const messages=(data.messages||[]).map((m:any)=>({id:String(m.id||''),from:m.sender_type==='customer'?'customer':(m.sender_type==='human'||m.sender_type==='business')?'human':m.sender_type==='system'?'system':'ai',text:String(m.content||''),type:String(m.message_type||'text'),metadata:m.metadata,createdAt:String(m.created_at||''),time:m.created_at?new Date(m.created_at).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}):''} as Msg));setChats(old=>old.map(c=>c.id===active.id?{...c,messages}:c));}catch(err){notify(err instanceof Error?err.message:'Message could not be sent.');}}}><input value={reply} onChange={e=>setReply(e.target.value)} disabled={!human} aria-disabled={!human} placeholder={human?'Type a message as human agent...':'Take over this chat to type a message'}/><button type="submit" aria-label="Send message" disabled={!human||!reply.trim()}><Send size={17}/></button></form>
              </section>
            </section>
          </>}

          {tab==='Appointment'&&<AppointmentPage days={days} setDays={setDays} updateDay={updateDay} updateBlock={updateBlock} items={availabilityItems} slot={slot} setSlot={setSlot} buffer={buffer} setBuffer={setBuffer} timezone={timezone} setTimezone={setTimezone} service={service} setService={setService} format={format} setFormat={setFormat} location={location} setLocation={setLocation} phone={phone} setPhone={setPhone} email={email} setEmail={setEmail} showPreview={showPreview} setShowPreview={setShowPreview} notify={notify} onSave={saveAvailability}/>}
          {tab==='Reports'&&<Reports period={period} setPeriod={setPeriod} reports={workspace.reports} onNotify={notify}/>}
          {tab==='Settings'&&<SettingsPage employees={workspace.employees||[]} section={settings} setSection={setSettings} onLogout={handleLogout} theme={theme} toggleTheme={toggleTheme} enableAlerts={enableAlerts} settingsData={settingsData} saving={settingsSaving} onSave={saveSettings} alertsEnabled={alertsEnabled} pushPermission={pushPermission} pushError={pushError} nativePlatform={Capacitor.isNativePlatform()} paymentData={cashfreePaymentData} onRefreshPayment={refreshCashfreePayment} notify={notify}/> }

          <footer className="footer"><span>Hupera AI Client · v1.1.0</span><span><ShieldCheck size={13}/> Secure workspace · Live organization data</span></footer>
          {rescheduleBooking&&createPortal(<div className="modal-backdrop" role="presentation" onClick={()=>!rescheduleSaving&&setRescheduleBooking(null)}><section className="reschedule-modal" role="dialog" aria-modal="true" aria-labelledby="reschedule-title" onClick={event=>event.stopPropagation()}><div className="reschedule-modal-head"><span className="reschedule-modal-icon"><CalendarDays size={20}/></span><div><h2 id="reschedule-title">Reschedule appointment</h2><p>Select a new appointment date and time.</p></div><button type="button" className="plain-icon" onClick={()=>setRescheduleBooking(null)} disabled={rescheduleSaving} aria-label="Close"><X size={19}/></button></div><label className="reschedule-field"><span><CalendarDays size={15}/> Appointment date</span><input type="date" value={rescheduleDate} min={new Date().toLocaleDateString('en-CA')} onChange={event=>setRescheduleDate(event.target.value)}/></label><label className="reschedule-field"><span><Clock3 size={15}/> Appointment time</span><input type="time" value={rescheduleTime} onChange={event=>setRescheduleTime(event.target.value)}/></label><div className="reschedule-modal-actions"><button type="button" className="outline-button" onClick={()=>setRescheduleBooking(null)} disabled={rescheduleSaving}>Cancel</button><button type="button" className="primary-button" onClick={()=>void submitReschedule()} disabled={rescheduleSaving||!rescheduleDate||!rescheduleTime}>{rescheduleSaving?'Saving…':'Confirm new time'}</button></div></section></div>,document.body)}
        </main>
      </div>

      <nav className="mobile-nav">{nav.map(([n,I])=><button key={n} className={tab===n?'active':''} onClick={()=>{setTab(n);setMobileChatOpen(false);}}><span className="mobile-nav-icon"><I size={19}/>{n==='Inbox'&&pendingReviewCount>0&&<i className="mobile-nav-badge">{pendingReviewCount>99?'99+':pendingReviewCount}</i>}</span><span>{n}</span></button>)}</nav>
      {toast&&<div className="toast"><CheckCircle2 size={16}/>{toast}</div>}
      {subscriptionRequired&&<div className="subscription-lock-screen" role="alertdialog" aria-modal="true"><div className="subscription-lock-card"><span className="subscription-lock-icon"><ShieldCheck size={24}/></span><h2>Subscription required</h2><p>{subscriptionRequired}</p><button type="button" className="primary-button" onClick={()=>{setSubscriptionRequired('');setTab('Settings');setSettings('Payments');}}>View plans &amp; renew with Cashfree</button></div></div>}
    </div>
  );
}

function AppointmentPage(p:any) {
  const {days,setDays,updateDay,updateBlock,items,slot,setSlot,buffer,setBuffer,timezone,setTimezone,service,setService,format,setFormat,location,setLocation,phone,setPhone,email,setEmail,showPreview,setShowPreview,notify,onSave}=p;
  const [copy,setCopy]=useState<Record<number,string>>({});
  const services=(items||[]).filter((x:any)=>x.kind==='service'&&x.active!==false);
  const people=(items||[]).filter((x:any)=>x.kind==='person'&&x.active!==false);
  const copyTo=(from:number,to:number)=>{
    setDays((old:Day[])=>old.map((d,i)=>i===to?{...d,enabled:old[from].enabled,blocks:old[from].blocks.map(b=>({...b,id:Date.now()+Math.random(),doctors:[...b.doctors],resourceIds:[...(b.resourceIds|| (b.resourceId?[b.resourceId]:[]))]}))}:d));
    notify(days[from].name+' schedule copied to '+days[to].name+'.');
  };
  const assignedIds=(block:Block)=>Array.isArray(block.resourceIds)&&block.resourceIds.length?block.resourceIds:(block.resourceId?[block.resourceId]:[]);
  const updateAssignedPeople=(di:number,block:Block,nextIds:string[])=>{
    const unique=[...new Set(nextIds)];
    updateBlock(di,block.id,{resourceIds:unique,resourceId:unique[0]||'',doctors:people.filter((person:any)=>unique.includes(String(person.id))).map((person:any)=>String(person.name))});
  };
  const addBlock=(day:Day)=>{
    setDays((old:Day[])=>old.map(d=>d.name===day.name?{...d,blocks:[...d.blocks,{id:Date.now()+Math.random(),department:'',doctors:[],from:'09:00 AM',to:'01:00 PM',fee:0,resourceId:'',resourceIds:[],serviceId:''}]}:d));
  };
  return <section className="appointment-page">
    <div className="panel config-panel">
      <div className="section-title inside"><div><h2>Availability defaults</h2><p>These settings are saved to this organisation and shared with the website booking flow.</p></div><span className="status-pill">{timezone}</span></div>
      <div className="settings-grid">
        <label>Default slot duration<select value={slot} onChange={e=>setSlot(e.target.value)}><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="45">45 minutes</option><option value="60">60 minutes</option></select></label>
        <label>Buffer between meetings<select value={buffer} onChange={e=>setBuffer(e.target.value)}><option value="0">No buffer</option><option value="5">5 minutes</option><option value="10">10 minutes</option><option value="15">15 minutes</option></select></label>
        <label>Timezone<input value={timezone} onChange={e=>setTimezone(e.target.value)}/></label>
        <label>Booking / service title<input value={service} onChange={e=>setService(e.target.value)} placeholder="Consultation"/></label>
        <label>Meeting format<select value={format} onChange={e=>setFormat(e.target.value)}><option>Phone / WhatsApp consultation</option><option>In-person visit</option><option>Video consultation</option><option>Phone call</option></select></label>
        <label>Location / meeting point<input value={location} onChange={e=>setLocation(e.target.value)} placeholder="Business address or meeting point"/></label>
        <label>Host notification phone<input value={phone} onChange={e=>setPhone(e.target.value)} placeholder="Business contact number"/></label>
        <label>Notification email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="Business notification email"/></label>
      </div>
    </div>
    <div className="section-title schedule-heading"><div><h2>Weekly schedule</h2><p>Each day and each working shift is shown in its own card.</p></div><button className="outline-button" onClick={()=>days.slice(1,6).forEach((_:Day,i:number)=>copyTo(0,i+1))}>Copy Monday to weekdays</button></div>
    <div className="schedule-list">{days.map((day:Day,di:number)=><section className={'panel day-card '+(!day.enabled?'day-disabled':'')} key={day.name}>
      <div className="day-head"><div className="day-title"><button className={'toggle '+(day.enabled?'on':'')} onClick={()=>updateDay(di,{enabled:!day.enabled})}><span/></button><div><h3>{day.name}</h3><small>{day.enabled?day.blocks.length+' working block(s)':'Unavailable'}</small></div></div>
        <div className="day-controls"><button className="text-button" onClick={()=>addBlock(day)}><Plus size={15}/> Add working block</button><select value={copy[di]||''} onChange={e=>{setCopy(v=>({...v,[di]:e.target.value}));if(e.target.value!=='')copyTo(di,Number(e.target.value))}}><option value="">Copy to…</option>{days.map((d:Day,i:number)=>i!==di&&<option key={d.name} value={i}>{d.name}</option>)}</select></div>
      </div>
      {day.enabled&&day.blocks.map((b:Block)=><div className="schedule-block" key={b.id}>
        <div className="block-top"><span className="block-label">WORKING SHIFT</span><button className="plain-icon" onClick={()=>updateDay(di,{blocks:day.blocks.filter(x=>x.id!==b.id)})}><X size={16}/></button></div>
        <div className="block-grid">
          <label className="wide-field">Department / service<select value={b.serviceId} onChange={e=>{const item=services.find((x:any)=>x.id===e.target.value);updateBlock(di,b.id,{serviceId:e.target.value,department:item?.name||''});}}><option value="">Select from Business Info</option>{services.map((item:any)=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <div className="wide-field assigned-people-field"><span className="field-label">Assigned people</span><div className="assigned-people-chips">{assignedIds(b).map(id=>{const person=people.find((x:any)=>String(x.id)===id);return <span className="assigned-person-chip" key={id}>{person?.name||'Assigned team member'}<button type="button" aria-label={'Remove '+(person?.name||'assigned person')} onClick={()=>updateAssignedPeople(di,b,assignedIds(b).filter(value=>value!==id))}><X size={13}/></button></span>})}</div><select value="" onChange={e=>{const id=e.target.value;if(id)updateAssignedPeople(di,b,[...assignedIds(b),id]);}}><option value="">Add team member…</option>{people.filter((person:any)=>!assignedIds(b).includes(String(person.id))).map((person:any)=><option key={person.id} value={person.id}>{person.name}</option>)}</select></div>
          <label>From<input type="time" value={time24(b.from)} onChange={e=>updateBlock(di,b.id,{from:time12(e.target.value)})}/></label>
          <label>To<input type="time" value={time24(b.to)} onChange={e=>updateBlock(di,b.id,{to:time12(e.target.value)})}/></label>
          <label>Fee (₹)<input type="number" min="0" value={b.fee} onChange={e=>updateBlock(di,b.id,{fee:Number(e.target.value)})}/></label>
        </div>
      </div>)}
      {day.enabled&&day.blocks.length===0&&<div className="empty-block">No shifts saved for this day. Add a working block and select a real department and team member.</div>}
      {!day.enabled&&<div className="empty-block">This day is switched off. Existing saved shifts remain unchanged until you save.</div>}
    </section>)}</div>
    {(!services.length||!people.length)&&<div className="empty-block">Add departments and assigned people in Business Info before creating a bookable shift. No sample staff have been inserted.</div>}
    <div className="appointment-footer"><button className="outline-button" onClick={()=>setShowPreview(!showPreview)}><CalendarDays size={15}/>{showPreview?'Hide slot preview':'Preview available slots'}</button><button className="primary-button" onClick={()=>void onSave()}><Check size={16}/> Save availability</button></div>
    {showPreview&&<section className="panel preview-panel"><h2>Available slot preview</h2><p className="muted-copy">Preview is calculated from the saved working shifts and selected duration.</p>{days.filter((d:Day)=>d.enabled).map((d:Day)=><div className="preview-day" key={d.name}><b>{d.name}</b>{d.blocks.map((b:Block)=><div className="preview-block" key={b.id}><span>{b.department||'Unassigned service'} · {b.doctors.join(', ')||'Unassigned person'}</span><div>{slotsFor(b.from,b.to,Number(slot),Number(buffer)).map(t=><span className="slot-pill" key={t}>{t}</span>)}</div></div>)}</div>)}</section>}
  </section>;
}

function time24(s:string) {
  const [t,a]=s.split(' ');
  let [h,m]=t.split(':').map(Number);
  if(a==='PM'&&h!==12)h+=12;
  if(a==='AM'&&h===12)h=0;
  return String(h).padStart(2,'0')+':'+String(m).padStart(2,'0');
}

function time12(s:string) {
  const [hh,mm]=s.split(':').map(Number);
  return String(hh%12||12).padStart(2,'0')+':'+String(mm).padStart(2,'0')+' '+(hh>=12?'PM':'AM');
}

function slotsFor(from:string,to:string,duration:number,buffer:number) {
  const a=time24(from).split(':').map(Number),z=time24(to).split(':').map(Number);
  let t=a[0]*60+a[1],end=z[0]*60+z[1],out:string[]=[];
  while(t+duration<=end&&out.length<14){
    out.push(time12(String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0')));
    t+=duration+buffer;
  }
  return out;
}

function Reports({period,setPeriod,reports,onNotify}:{period:string;setPeriod:(s:string)=>void;reports:any;onNotify:(message:string)=>void}) {
  const [exporting,setExporting]=useState('');
  const [exportStatus,setExportStatus]=useState('');
  const bookings=reports?.appointments||{},messages=reports?.messages||{},revenue=reports?.revenue||{},customers=reports?.customers||{},conversations=reports?.conversations||{},ai=reports?.ai_responses||{},conversions=reports?.conversions||{},leads=reports?.leads||{};
  const currency=reports?.currency||'INR';
  const money=(v:any)=>new Intl.NumberFormat('en-IN',{style:'currency',currency,maximumFractionDigits:0}).format(Number.isFinite(Number(v))?Number(v):0);
  const humanResponses=Number(messages.human_replies??Math.max(0,Number(messages.sent||0)-Number(ai.total||0)));
  const conversionRate=Number(leads.total||0)?(Number(conversions.total||0)/Number(leads.total||0))*100:0;
  const aiShare=Number(ai.total||0)+humanResponses?Number(ai.total||0)/(Number(ai.total||0)+humanResponses)*100:0;
  const rows=[
    ['Period (days)',reports?.period_days??period],['Appointments',bookings.total??0],['Pending appointments',bookings.pending??0],['Confirmed appointments',bookings.confirmed??0],['Cancelled appointments',bookings.cancelled??0],['Completed appointments',bookings.completed??0],['Upcoming appointments',bookings.upcoming??0],['Customers',customers.total??0],['Conversations',conversations.total??0],['Leads',leads.total??0],['Converted leads',conversions.total??0],['Lead conversion rate (%)',conversionRate.toFixed(1)],['Revenue collected',revenue.collected_value??0],['Booked value',revenue.booked_value??0],['Customer messages',messages.received??0],['AI responses',ai.total??0],['Human / staff responses',humanResponses],['AI share of staff responses (%)',aiShare.toFixed(1)]
  ];
  const statusRows=Array.isArray(reports?.status_breakdown)?reports.status_breakdown:[];
  const sourceRows=Array.isArray(reports?.source_breakdown)?reports.source_breakdown:[];
  const departmentRows=Array.isArray(reports?.department_breakdown)?reports.department_breakdown:[];
  const dailyRows=Array.isArray(reports?.daily)?reports.daily:[];


  const dailyMax=Math.max(1,...dailyRows.map((x:any)=>Number(x.received_messages||0)));
  const dailyPoints=dailyRows.map((x:any,i:number)=>(dailyRows.length>1?40+i*(520/(dailyRows.length-1)):300)+','+(170-(Number(x.received_messages||0)/dailyMax)*130)).join(' ');
  const aiHandled=Number(ai.total||0),humanHandled=humanResponses,aiReplyShare=aiHandled+humanHandled?Math.round(aiHandled/(aiHandled+humanHandled)*100):0;
  const exportSections:ReportExportSection[]=[
    {title:'Appointments & revenue',rows:rows.map(([label,value]:any)=>({label:String(label),value:String(String(label).toLowerCase().includes('revenue')||String(label).toLowerCase().includes('value')?money(value):value)}))},
    {title:'Appointment status breakdown',rows:statusRows.map((item:any)=>({label:String(item.status||'unknown').replace(/_/g,' '),value:String(item.total??0)}))},
    {title:'Booking sources',rows:sourceRows.map((item:any)=>({label:String(item.source||'unknown'),value:String(item.total??0)}))},
    {title:'AI workload vs human handover',rows:[{label:'AI replies',value:String(Number(ai.total||0))},{label:'Human / staff replies',value:String(humanResponses)},{label:'AI reply share',value:aiShare.toFixed(1)+'%'}]},
    {title:'Department-wise patient flow',rows:departmentRows.map((item:any)=>({label:String(item.department||'Unassigned'),value:String(item.total??0)}))},
    {title:'Daily incoming message volume',rows:dailyRows.map((item:any)=>({label:String(item.day||'Day'),value:String(item.received_messages??0)}))}
  ];
  const runExport=async(format:string,action:()=>Promise<string>)=>{
    if(exporting)return;
    setExporting(format);setExportStatus('Preparing '+format+' report…');
    try{const result=await action();setExportStatus(result);onNotify(Capacitor.isNativePlatform()?'Report downloaded successfully':'Report download started successfully');const menu=document.querySelector<HTMLDetailsElement>('.report-export-menu[open]');if(menu)menu.open=false;}
    catch(error){setExportStatus(error instanceof Error?error.message:'Report export failed. Please try again.');}
    finally{setExporting('');}
  };
  const exportSuffix=period.replace(/\s+/g,'-');
  const donutColors:any={confirmed:'#16a34a',pending:'#f59e0b',cancelled:'#ef4444',no_show:'#7c3aed',completed:'#0d9488',rescheduled:'#3b82f6'};
  let donutCursor=0;
  const donutStops=statusRows.map((item:any)=>{const pct=Number(bookings.total||0)?Number(item.total||0)/Number(bookings.total)*100:0;const start=donutCursor;donutCursor+=pct;return (donutColors[String(item.status||'').toLowerCase()]||'#94a3b8')+' '+start+'% '+donutCursor+'%';}).join(',');
  const chartValues=statusRows.map((x:any)=>({label:String(x.status||'Other').replace(/_/g,' '),value:Number(x.total||0)}));
  const maxChart=Math.max(1,...chartValues.map((x:any)=>x.value));
  return <section className="panel module-panel">
    <div className="toolbar"><div><h2>Performance overview</h2><p>Metrics from this organisation's live database.</p></div><select value={period} onChange={e=>setPeriod(e.target.value)}><option>7 days</option><option>30 days</option><option>90 days</option></select></div>
    {exportStatus&&<p className="muted-copy" role="status" aria-live="polite">{exportStatus}</p>}
    {!reports?<div className="empty-block">Report data is not available yet. It will load automatically when the next workspace sync completes.</div>:<>
      <div className="stats-grid report-metrics">
        <Metric icon={CalendarCheck} label="Appointments" value={String(bookings.total??0)} change="Live" detail={period}/>
        <Metric icon={Users} label="Customers" value={String(customers.total??0)} change="Live" detail="workspace total"/>
        <Metric icon={TrendingUp} label="Conversion rate" value={conversionRate.toFixed(1)+'%'} change="Live" detail="converted leads / new leads"/>
        <Metric icon={Bot} label="AI responses" value={String(ai.total??0)} change="Live" detail="AI sent messages"/>
        <Metric icon={MessageCircle} label="Human responses" value={String(humanResponses)} change="Live" detail="staff sent messages"/>
      </div>
      <section className="panel-inner insight-card"><div className="insight-heading"><div><h3>Appointment status</h3><p>Confirmed, pending, cancelled and completed</p></div><CalendarCheck size={18}/></div><div className="donut-layout"><div className="donut-ring" style={{background:donutStops?'conic-gradient('+donutStops+')':'#e8edf4'}}><div><b>{bookings.total||0}</b><small>Total</small></div></div><div className="donut-legend">{statusRows.map((item:any)=><div key={item.status}><i style={{background:donutColors[String(item.status||'').toLowerCase()]||'#94a3b8'}}/><span>{String(item.status||'Other').replace(/_/g,' ')}</span><b>{item.total}</b></div>)}</div></div></section>
      <section className="panel-inner insight-card"><div className="insight-heading"><div><h3>Department-wise patient flow</h3><p>Appointment volume by service / department</p></div><Stethoscope size={18}/></div>{departmentRows.length?departmentRows.map((item:any)=><div className="department-bar" key={item.department}><div><span>{item.department}</span><b>{item.total}</b></div><i><span style={{width:(Number(item.total||0)/Math.max(1,...departmentRows.map((x:any)=>Number(x.total||0)))*100)+'%'}}/></i></div>):<p>Department-level data is not available yet.</p>}</section>
      <div className="panel-inner report-data-panel">
        <div className="section-title inside"><div><h3>Appointments & revenue</h3><p>Real totals for the selected reporting period.</p></div><details className="report-export-menu"><summary className="outline-button"><Download size={14}/> Export Report</summary><div className="report-export-options"><button type="button" disabled={!!exporting} onClick={()=>void runExport('PDF',()=>exportReportPdf('hupera-report-'+exportSuffix+'.pdf','Hupera AI — Workspace Report',period+' · Live workspace data',exportSections))}><FileText size={14}/> {exporting==='PDF'?'Preparing PDF…':'Export as PDF'}</button><button type="button" disabled={!!exporting} onClick={()=>void runExport('CSV',()=>exportReportCsv('hupera-report-'+exportSuffix+'.csv',exportSections))}><Download size={14}/> {exporting==='CSV'?'Preparing CSV…':'Export as CSV / Excel'}</button><button type="button" disabled={!!exporting} onClick={()=>void runExport('PNG',()=>exportReportPng('hupera-report-'+exportSuffix+'.png','Hupera AI — Workspace Report',period+' · Live workspace data',exportSections))}><Download size={14}/> {exporting==='PNG'?'Preparing PNG…':'Download as PNG'}</button></div></details></div>
        {rows.map(([label,value])=><div className="summary-line" key={String(label)}><div><small>{label}</small><b>{String(label).toLowerCase().includes('revenue')||String(label).toLowerCase().includes('value')?money(value):String(value)}</b></div></div>)}
      </div>
      <div className="report-visual-card"><div className="section-title inside"><div><h3>Workspace performance</h3><p>Visualised from live reporting totals.</p></div></div><svg id="hupera-report-visual" className="report-svg" viewBox="0 0 1200 560" role="img" aria-label="Appointment status bars and AI versus team response line"><rect width="1200" height="560" rx="24" fill="#f7f9ff"/><text x="48" y="54" fontSize="25" fontWeight="700" fill="#1b2a44">Appointment status</text>{chartValues.slice(0,6).map((v:any,i:number)=><g key={v.label}><text x="48" y={112+i*58} fontSize="18" fill="#52627a">{v.label}</text><rect x="260" y={91+i*58} width="650" height="25" rx="12" fill="#e4eaf5"/><rect x="260" y={91+i*58} width={650*v.value/maxChart} height="25" rx="12" fill="#3976d7"/><text x="930" y={112+i*58} fontSize="18" fontWeight="700" fill="#1b2a44">{v.value}</text></g>)}<text x="48" y="475" fontSize="25" fontWeight="700" fill="#1b2a44">AI vs team responses</text><path d="M300 470 L650 390 L1000 470" fill="none" stroke="#12a37a" strokeWidth="5" strokeLinecap="round"/><circle cx="300" cy="470" r="10" fill="#3976d7"/><circle cx="650" cy="390" r="10" fill="#12a37a"/><circle cx="1000" cy="470" r="10" fill="#3976d7"/><text x="270" y="525" fontSize="18" fill="#52627a">AI {Number(ai.total||0)}</text><text x="600" y="355" fontSize="18" fill="#52627a">Combined responses {Number(ai.total||0)+humanResponses}</text><text x="950" y="525" fontSize="18" fill="#52627a">Team {humanResponses}</text></svg></div>
      <div className="report-grid" style={{marginTop:16}}>
        <div className="panel-inner"><h3>Booking sources</h3>{sourceRows.length?sourceRows.map((item:any)=><div className="summary-line" key={item.source}><div><small>{item.source||'unknown'}</small><b>{item.total}</b></div></div>):<p>No booking source data for this period.</p>}</div>
      </div>
      <div className="report-grid report-insights">
        
        <section className="panel-inner insight-card"><div className="insight-heading"><div><h3>AI workload vs human handover</h3><p>Reply volume share, not inferred conversation closure</p></div><Bot size={18}/></div><div className="workload-value">{aiReplyShare}% <small>AI reply share</small></div><div className="workload-track"><span style={{width:aiReplyShare+'%'}}/></div><div className="workload-legend"><span>🤖 AI replies <b>{aiHandled}</b></span><span>👤 Human replies <b>{humanHandled}</b></span></div></section>
        
        <section className="panel-inner insight-card"><div className="insight-heading"><div><h3>Daily message volume</h3><p>Incoming customer messages · {period}</p></div><MessageCircle size={18}/></div>{dailyRows.length?<svg className="daily-volume-chart" viewBox="0 0 600 210" role="img" aria-label="Daily incoming message volume"><path d="M40 170 H560" stroke="#e2e8f0" strokeWidth="2"/><polyline points={dailyPoints} fill="none" stroke="#16a34a" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>{dailyRows.map((item:any,i:number)=><circle key={item.day} cx={dailyRows.length>1?40+i*(520/(dailyRows.length-1)):300} cy={170-(Number(item.received_messages||0)/dailyMax)*130} r="4" fill="#16a34a"/>)}<text x="40" y="198" fontSize="12" fill="#64748b">{dailyRows[0]?.day||''}</text><text x="560" y="198" textAnchor="end" fontSize="12" fill="#64748b">{dailyRows[dailyRows.length-1]?.day||''}</text></svg>:<p>Daily message trend is not available yet.</p>}</section>
      </div>
    </>}
  </section>;
}

function SettingsPage({employees,section,setSection,onLogout,enableAlerts,settingsData,saving,onSave,alertsEnabled,pushPermission,pushError,nativePlatform,paymentData,onRefreshPayment,notify}:{employees:any[];section:string;setSection:(s:string)=>void;onLogout:()=>void;theme:'light'|'dark';toggleTheme:()=>void;enableAlerts:()=>void;settingsData:any;saving:boolean;onSave:(organization:any,preferences:any)=>void;alertsEnabled:boolean;pushPermission:string;pushError:string;nativePlatform:boolean;paymentData:any;onRefreshPayment:(orderId?:string)=>Promise<any>;notify:(message:string)=>void}) {
  const items=[['Business profile','Business details'],['WhatsApp integration','Connected channel status'],['AI Workforce','Configured AI employees'],['Appointment Payment Setup & Deposit Rules','UPI, QR and appointment deposits'],['Payments','Cashfree subscription gateway'],['Team & permissions','Workspace access'],['Notifications','Device alerts and preferences'],['Google Calendar','Calendar connection status'],['Patient discovery','Publish your hospital listing']];
  const org=settingsData?.organization||{},prefs=settingsData?.preferences||{},integrations=settingsData?.integrations||{};
  const [draft,setDraft]=useState<any>({});
  const [preferences,setPreferences]=useState<any>({});
  const [paymentCycle,setPaymentCycle]=useState<'monthly'|'annually'>('monthly');
  const [paymentBusy,setPaymentBusy]=useState(false);
  const [paymentError,setPaymentError]=useState('');
  const [paymentNotice,setPaymentNotice]=useState('');
  const [appointmentPayment,setAppointmentPayment]=useState<any>(null);
  const [depositRules,setDepositRules]=useState<any>({deposit_enabled:false,deposit_mode:'fixed',deposit_value:0});
  const [appointmentPaymentBusy,setAppointmentPaymentBusy]=useState(false);
  const [appointmentPaymentError,setAppointmentPaymentError]=useState('');
  const [appointmentQrFile,setAppointmentQrFile]=useState<File|null>(null);
  const [clearAppointmentQr,setClearAppointmentQr]=useState(false);
  const [gatewayDraft,setGatewayDraft]=useState<any>({provider:'cashfree',environment:'sandbox',client_id:'',client_secret:'',webhook_secret:'',merchant_reference:''});
  const [gatewayBusy,setGatewayBusy]=useState(false);
  const [directoryEnabled,setDirectoryEnabled]=useState(false);
  const [directoryBusy,setDirectoryBusy]=useState(false);
  const [directoryError,setDirectoryError]=useState('');
  const [teamData,setTeamData]=useState<any>({members:[],can_manage:false});
  const [teamEmail,setTeamEmail]=useState('');
  const [teamRole,setTeamRole]=useState('member');
  const [teamBusy,setTeamBusy]=useState(false);
  const [teamError,setTeamError]=useState('');
  useEffect(()=>{setDraft({name:org.name||'',industry:org.industry||'',country:org.country||'',timezone:org.timezone||'Asia/Kolkata',currency:org.currency||'INR',website:org.website||'',description:org.description||'',notification_email:org.notification_email||'',business_phone:org.business_phone||''});setPreferences({...prefs});},[settingsData]);
  const status=(value:any)=>value?.status||'Not connected';
  useEffect(()=>{if(section!=='Patient discovery')return;let active=true;setDirectoryError('');getHuperaResource<any>('patient_directory').then(result=>{if(active)setDirectoryEnabled(!!result.enabled);}).catch(error=>{if(active)setDirectoryError(error instanceof Error?error.message:'Could not load directory settings.');});return()=>{active=false;};},[section]);
  const saveDirectory=async()=>{setDirectoryBusy(true);setDirectoryError('');try{const result=await postHuperaAction<any>('patient_directory_save',{enabled:directoryEnabled});setDirectoryEnabled(!!result.enabled);notify(result.enabled?'Your provider listing is now visible in Hupera Care.':'Your provider listing is hidden from patient discovery.');}catch(error){setDirectoryError(error instanceof Error?error.message:'Could not update provider visibility.');}finally{setDirectoryBusy(false);}};
  const refreshTeam=async()=>{setTeamError('');try{const result=await getHuperaResource<any>('team');setTeamData(result);}catch(error){setTeamError(error instanceof Error?error.message:'Could not load workspace team.');}};
  useEffect(()=>{if(section==='Team & permissions')void refreshTeam();},[section]);
  const addTeamMember=async()=>{setTeamBusy(true);setTeamError('');try{await postHuperaAction<any>('team_member_add',{email:teamEmail,role:teamRole});setTeamEmail('');notify('Team member added to this workspace.');await refreshTeam();}catch(error){setTeamError(error instanceof Error?error.message:'Could not add this team member.');}finally{setTeamBusy(false);}};
  const changeTeamRole=async(member:any,role:string)=>{setTeamBusy(true);setTeamError('');try{await postHuperaAction<any>('team_member_role',{member_user_id:member.user_id,role});notify('Team role updated.');await refreshTeam();}catch(error){setTeamError(error instanceof Error?error.message:'Could not update team role.');}finally{setTeamBusy(false);}};
  const removeTeamMember=async(member:any)=>{if(!window.confirm('Remove '+(member.name||member.email)+' from this workspace?'))return;setTeamBusy(true);setTeamError('');try{await postHuperaAction<any>('team_member_remove',{member_user_id:member.user_id});notify('Team member removed.');await refreshTeam();}catch(error){setTeamError(error instanceof Error?error.message:'Could not remove team member.');}finally{setTeamBusy(false);}};
  useEffect(()=>{if(section!=='Appointment Payment Setup & Deposit Rules')return;let active=true;setAppointmentPaymentError('');const refreshAppointmentPayment=()=>{Promise.all([getHuperaResource<any>('clinic-payments'),getHuperaResource<any>('clinic-deposit-settings')]).then(([payments,deposits])=>{if(!active)return;setAppointmentPayment({...payments,qr_url:payments.qr_url?'https://hupera-ai.hatchable.site'+payments.qr_url:null});setGatewayDraft((old:any)=>({...old,provider:payments.automation_provider||'cashfree',environment:payments.automation_environment||'sandbox',merchant_reference:payments.automation_merchant_ref||'',client_id:'',client_secret:'',webhook_secret:''}));setDepositRules({deposit_enabled:!!deposits.deposit_enabled,deposit_mode:deposits.deposit_mode||'fixed',deposit_value:Number(deposits.deposit_value||0),gateway_ready:!!deposits.gateway_ready,manual_ready:!!deposits.manual_ready,gateway_status:deposits.gateway_status||'not_connected'});}).catch(error=>{if(active)setAppointmentPaymentError(error instanceof Error?error.message:'Could not load appointment payment settings.');});};window.addEventListener('hupera:payment-settings-updated',refreshAppointmentPayment);refreshAppointmentPayment();return()=>{active=false;window.removeEventListener('hupera:payment-settings-updated',refreshAppointmentPayment);};},[section]);
  const saveAppointmentPayment=async()=>{setAppointmentPaymentBusy(true);setAppointmentPaymentError('');try{let qrData:string|undefined,mime:string|undefined;if(appointmentQrFile){if(appointmentQrFile.size>1024*1024)throw new Error('Choose a PNG/JPG QR image smaller than 1 MB.');if(!['image/png','image/jpeg'].includes(appointmentQrFile.type))throw new Error('QR image must be PNG or JPG.');mime=appointmentQrFile.type;qrData=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(new Error('Could not read the QR image.'));reader.readAsDataURL(appointmentQrFile);});}const saved=await postHuperaAction<any>('clinic_payments_save',{upi_id:String(appointmentPayment?.upi_id||'').trim(),payment_mode:String(appointmentPayment?.payment_mode||'manual'),qr_data:qrData,qr_mime_type:mime,clear_qr:clearAppointmentQr});setAppointmentPayment({...saved,qr_url:saved.qr_url?'https://hupera-ai.hatchable.site'+saved.qr_url:null});setAppointmentQrFile(null);setClearAppointmentQr(false);notify('Appointment payment details synced with website and WhatsApp.');}catch(error){setAppointmentPaymentError(error instanceof Error?error.message:'Could not save appointment payment details.');}finally{setAppointmentPaymentBusy(false);}};
  const saveAppointmentGateway=async()=>{setGatewayBusy(true);setAppointmentPaymentError('');try{const saved=await postHuperaAction<any>('clinic_payment_connection_save',gatewayDraft);setAppointmentPayment((old:any)=>({...old,automation_provider:saved.provider,automation_environment:saved.environment,automation_status:saved.status,automation_merchant_ref:saved.merchant_reference,payment_mode:'automation',credentials_saved:saved.credentials_saved,webhook_url:saved.webhook_url}));setGatewayDraft((old:any)=>({...old,client_id:'',client_secret:'',webhook_secret:''}));notify(saved.message||'Gateway credentials validated and encrypted.');}catch(error){setAppointmentPaymentError(error instanceof Error?error.message:'Could not connect the appointment payment gateway.');}finally{setGatewayBusy(false);}};
  const disconnectAppointmentGateway=async()=>{if(!window.confirm('Disconnect this business payment gateway?'))return;setGatewayBusy(true);setAppointmentPaymentError('');try{const saved=await postHuperaAction<any>('clinic_payment_connection_disconnect',{});setAppointmentPayment((old:any)=>({...old,automation_status:saved.status,payment_mode:'manual',credentials_saved:false,webhook_verified_at:null}));notify('Appointment payment gateway disconnected.');}catch(error){setAppointmentPaymentError(error instanceof Error?error.message:'Could not disconnect the payment gateway.');}finally{setGatewayBusy(false);}};
  const saveDepositRules=async()=>{setAppointmentPaymentBusy(true);setAppointmentPaymentError('');try{const saved=await postHuperaAction<any>('clinic_deposit_save',{deposit_enabled:!!depositRules.deposit_enabled,deposit_mode:depositRules.deposit_mode,deposit_value:Number(depositRules.deposit_value)});setDepositRules((old:any)=>({...old,...saved}));notify(saved.message||'Appointment deposit rules saved.');}catch(error){setAppointmentPaymentError(error instanceof Error?error.message:'Could not save deposit rules.');}finally{setAppointmentPaymentBusy(false);}};

  const startCashfreePayment=async()=>{
    setPaymentBusy(true);setPaymentError('');setPaymentNotice('');
    try{
      const order=await createCashfreeSubscriptionOrder(paymentCycle);
      if(order?.active||order?.owner_entitlement){
        await onRefreshPayment();
        setPaymentNotice(order.message||'Your subscription is already active.');
        return;
      }
      if(!order?.payment_session_id||!order?.order_id)throw new Error(order?.error||'Cashfree did not return a valid payment session.');
      await onRefreshPayment(order.order_id);
      const sdk=await loadCashfreeSdk();
      const cashfree=sdk({mode:order.environment==='production'?'production':'sandbox'});
      const checkout=await cashfree.checkout({paymentSessionId:order.payment_session_id,redirectTarget:'_self'});
      if(checkout?.error)throw new Error(checkout.error.message||'Cashfree checkout could not be started.');
      if(checkout?.redirect)return;
      const verified=await onRefreshPayment(order.order_id);
      if(verified?.reconciliation?.paid)setPaymentNotice('Payment verified. Your Hupera AI subscription is active.');
      else setPaymentNotice('Checkout was closed or is still pending. Refresh status after completing payment.');
    }catch(error){setPaymentError(error instanceof Error?error.message:'Unable to start Cashfree checkout.');}
    finally{setPaymentBusy(false);}
  };

  return <section className="panel module-panel">
    <div className="toolbar"><div><h2>Workspace settings</h2><p>Settings are loaded from the authenticated organisation.</p></div></div>
    <div className="settings-layout">
      <div className="settings-menu">{items.map(([a,b])=><button type="button" className={section===a?'active':''} key={a} onClick={()=>setSection(a)}><span><b>{a}</b><small>{b}</small></span><ChevronRight size={15}/></button>)}</div>
      <div className="settings-detail">
        <div className="settings-detail-icon"><Settings size={20}/></div><h3>{section}</h3>
        {section==='Business profile'&&<><p>Edit business information saved to the signed-in organisation.</p>
          {([['name','Business name'],['industry','Industry'],['country','Country'],['timezone','Timezone'],['currency','Currency'],['website','Website'],['description','Business description'],['notification_email','Notification email'],['business_phone','Business phone']] as const).map(([key,label])=><label key={key}>{label}<input value={draft[key]||''} onChange={e=>setDraft((old:any)=>({...old,[key]:e.target.value}))}/></label>)}
          <button className="primary-button" disabled={saving||!settingsData} onClick={()=>onSave(draft,preferences)}>{saving?'Saving…':'Save business profile'}</button>
        </>}
        {section==='Patient discovery'&&<div className="patient-directory-settings"><p>Choose whether patients can discover your hospital or clinic in the Hupera Care app. Only your public business name, description, location, departments, specialists and booking availability are listed.</p><div className="summary-line"><div><small>Patient directory visibility</small><b>{directoryEnabled?'Published':'Hidden'}</b></div><input aria-label="Publish hospital in patient directory" type="checkbox" checked={directoryEnabled} onChange={e=>setDirectoryEnabled(e.target.checked)}/></div><div className="appointment-gateway-status"><b>Privacy and booking controls</b><span>Your private inbox, patient records, staff accounts and payment credentials are never shown in the public directory.</span><small>Patients can only book from active departments and specialist schedules already configured in your workspace.</small></div>{directoryError&&<div className="cashfree-error" role="alert">{directoryError}</div>}<button type="button" className="primary-button" disabled={directoryBusy} onClick={()=>void saveDirectory()}>{directoryBusy?'Saving…':'Save directory visibility'}</button></div>}
        {section==='WhatsApp integration'&&<><p>WhatsApp credentials remain protected on the server. This view shows the live connection without exposing access tokens.</p><div className="integration-state"><MessageCircle/><div><b>{status(integrations.whatsapp)}</b><small>{integrations.whatsapp?.verified_name||integrations.whatsapp?.display_phone_number||'No connected WhatsApp sender is available.'}</small></div></div><div className="summary-line"><div><small>Last updated</small><b>{integrations.whatsapp?.updated_at?new Date(integrations.whatsapp.updated_at).toLocaleString('en-IN'):'—'}</b></div></div></>}
        {section==='AI Workforce'&&<><p>Manage AI employees enabled for this workspace. Status is synced from your organisation.</p>{employees.length?employees.map((employee:any)=><div className="integration-state" key={employee.id}><Bot/><div><b>{employee.name||employee.employee_type||'AI employee'}</b><small>{employee.description||employee.employee_type||'Workspace AI employee'} · {employee.status||'Status unavailable'}</small></div></div>):<div className="empty-block">No AI employees are configured for this workspace yet.</div>}<div className="summary-line"><div><small>AI approval required</small><b>{preferences.ai_approval_required===false?'No':'Yes'}</b></div><input aria-label="AI approval required" type="checkbox" checked={preferences.ai_approval_required!==false} onChange={e=>setPreferences((old:any)=>({...old,ai_approval_required:e.target.checked}))}/></div><button className="primary-button" disabled={saving} onClick={()=>onSave({},preferences)}>Save AI preferences</button></>}
        {section==='Payments'&&<div className="cashfree-payment-panel">
          <div className="cashfree-brand-row"><span className="cashfree-mark"><CreditCard size={20}/></span><div><b>Cashfree Payments</b><small>Secure subscription checkout</small></div><span className="cashfree-secure"><ShieldCheck size={13}/> Secure</span></div>
          <p>Renew or activate your Hupera AI subscription securely. Cashfree shows the payment methods enabled for your account, including UPI apps and cards where available.</p>
          <div className="cashfree-plan-picker" role="group" aria-label="Choose subscription billing cycle">
            <button type="button" className={paymentCycle==='monthly'?'selected':''} onClick={()=>setPaymentCycle('monthly')}><b>Monthly</b><strong>₹999</strong><small>per month</small></button>
            <button type="button" className={paymentCycle==='annually'?'selected':''} onClick={()=>setPaymentCycle('annually')}><b>Annual</b><strong>₹9,990</strong><small>per year</small></button>
          </div>
          <div className="cashfree-subscription-status"><span>Subscription status</span><b>{paymentData?.subscription?.status||'Loading status…'}</b>{paymentData?.subscription?.current_period_end&&<small>Valid until {new Date(paymentData.subscription.current_period_end).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'})}</small>}</div>
          {paymentData?.subscription?.owner_entitlement&&<div className="cashfree-notice">Owner account · All subscription features are unlocked.</div>}
          {paymentNotice&&<div className="cashfree-notice" role="status">{paymentNotice}</div>}
          {paymentError&&<div className="cashfree-error" role="alert">{paymentError}</div>}
          <button type="button" className="primary-button cashfree-pay-button" disabled={paymentBusy||!paymentData?.configured||paymentData?.subscription?.owner_entitlement||paymentData?.subscription?.status==='active'} onClick={()=>void startCashfreePayment()}>{paymentBusy?'Preparing secure checkout…':paymentData?.subscription?.status==='active'?'Subscription active':'Pay securely with Cashfree'}</button>
          <button type="button" className="outline-button cashfree-refresh-button" disabled={paymentBusy} onClick={()=>void onRefreshPayment(paymentData?.payments?.find((item:any)=>String(item.status||'').toLowerCase()!=='paid')?.order_id).catch(error=>setPaymentError(error instanceof Error?error.message:'Unable to refresh payment status.'))}><RefreshCw size={14}/> Refresh payment status</button>
          {!paymentData?.configured&&!paymentData?.subscription?.owner_entitlement&&<small className="cashfree-help">Cashfree merchant setup is not complete yet. Payments will be enabled when the gateway is configured.</small>}
          <div className="cashfree-methods"><span>UPI</span><span>Cards</span><span>Netbanking</span><span>Wallets*</span></div>
          <small className="cashfree-help">*Available payment methods depend on your Cashfree merchant configuration and customer eligibility.</small>
        </div>}
        {section==='Appointment Payment Setup & Deposit Rules'&&<div className="appointment-payment-settings">
          <p>These settings use the same business payment profile as website bookings and the WhatsApp appointment flow.</p>
          <div className="integration-state"><CreditCard/><div><b>Manual UPI / QR payment</b><small>{appointmentPayment?.has_qr||appointmentPayment?.upi_id?'Payment details configured':'Add a UPI ID or QR code to receive appointment payments.'}</small></div></div>
          <label>Business UPI ID<input value={appointmentPayment?.upi_id||''} onChange={event=>setAppointmentPayment((old:any)=>({...old,upi_id:event.target.value}))} placeholder="clinic@okaxis" maxLength={256}/></label>
          <label>Upload payment QR (PNG/JPG, under 1 MB)<input type="file" accept="image/png,image/jpeg" onChange={event=>{setAppointmentQrFile(event.target.files?.[0]||null);setClearAppointmentQr(false);}}/></label>
          {(appointmentPayment?.qr_url||appointmentPayment?.has_qr)&&!clearAppointmentQr&&<div className="appointment-qr-preview"><img src={appointmentPayment.qr_url||''} alt="Saved business payment QR"/><button type="button" className="outline-button" onClick={()=>setClearAppointmentQr(true)}>Remove saved QR</button></div>}
          {appointmentQrFile&&<small>Selected: {appointmentQrFile.name}</small>}
          {clearAppointmentQr&&<small>Saved QR will be removed when you save.</small>}
          <button type="button" className="primary-button" disabled={appointmentPaymentBusy||!appointmentPayment} onClick={()=>void saveAppointmentPayment()}>{appointmentPaymentBusy?'Saving…':'Save UPI / QR details'}</button>
          <div className="appointment-deposit-divider"/><h3>Secure appointment payment gateway</h3>
          <p>Connect this business’s Cashfree or Razorpay merchant account. API credentials are validated and encrypted on the Hupera server; they are never stored on this device.</p>
          <label>Payment gateway<select value={gatewayDraft.provider} onChange={event=>setGatewayDraft((old:any)=>({...old,provider:event.target.value}))}><option value="cashfree">Cashfree Payments</option><option value="razorpay">Razorpay</option></select></label>
          <label>Environment<select value={gatewayDraft.environment} onChange={event=>setGatewayDraft((old:any)=>({...old,environment:event.target.value}))}><option value="sandbox">Sandbox / test</option><option value="production">Production / live</option></select></label>
          <label>API Key ID / Client ID<input value={gatewayDraft.client_id} onChange={event=>setGatewayDraft((old:any)=>({...old,client_id:event.target.value}))} autoComplete="off" placeholder="Merchant API key ID"/></label>
          <label>API Key Secret / Client Secret<input type="password" value={gatewayDraft.client_secret} onChange={event=>setGatewayDraft((old:any)=>({...old,client_secret:event.target.value}))} autoComplete="new-password" placeholder="Merchant API key secret"/></label>
          {gatewayDraft.provider==='razorpay'&&<label>Razorpay webhook secret<input type="password" value={gatewayDraft.webhook_secret} onChange={event=>setGatewayDraft((old:any)=>({...old,webhook_secret:event.target.value}))} autoComplete="new-password" placeholder="Webhook signing secret"/></label>}
          <label>Merchant reference (optional)<input value={gatewayDraft.merchant_reference} onChange={event=>setGatewayDraft((old:any)=>({...old,merchant_reference:event.target.value}))} placeholder="Internal merchant label"/></label>
          <div className="appointment-gateway-status"><b>Connection status: {appointmentPayment?.automation_status||'not connected'}</b><span>Credentials encrypted: {appointmentPayment?.credentials_saved?'Yes':'No'} · Signed webhook verified: {appointmentPayment?.webhook_verified_at?'Yes':'No'}</span><small>{appointmentPayment?.last_connection_error||'Automatic appointment deposits remain disabled until a signed production webhook is verified.'}</small></div>
          <small>Webhook URL: <code>https://hupera-ai.hatchable.site/api/clinic-payment-webhook</code></small>
          <button type="button" className="primary-button" disabled={gatewayBusy||!gatewayDraft.client_id.trim()||!gatewayDraft.client_secret.trim()|| (gatewayDraft.provider==='razorpay'&&!gatewayDraft.webhook_secret.trim())} onClick={()=>void saveAppointmentGateway()}>{gatewayBusy?'Validating securely…':'Validate & encrypt credentials'}</button>
          {appointmentPayment?.credentials_saved&&<button type="button" className="outline-button" disabled={gatewayBusy} onClick={()=>void disconnectAppointmentGateway()}>Disconnect merchant</button>}
          <div className="appointment-deposit-divider"/><h3>Appointment deposit rules</h3>
          <p>One deposit rule applies to website and WhatsApp appointments. Manual UPI/QR payments stay pending until staff verify and approve the payment.</p>
          <label className="appointment-deposit-toggle"><input type="checkbox" checked={!!depositRules.deposit_enabled} onChange={event=>setDepositRules((old:any)=>({...old,deposit_enabled:event.target.checked}))}/> Require an advance deposit for new appointments</label>
          <label>Deposit calculation<select value={depositRules.deposit_mode||'fixed'} onChange={event=>setDepositRules((old:any)=>({...old,deposit_mode:event.target.value}))}><option value="fixed">Fixed amount (₹)</option><option value="percentage">Percentage of appointment fee (%)</option></select></label>
          <label>Deposit value<input type="number" min="0.01" max={depositRules.deposit_mode==='percentage'?100:100000} step="0.01" value={depositRules.deposit_value??0} onChange={event=>setDepositRules((old:any)=>({...old,deposit_value:event.target.value}))}/></label>
          <button type="button" className="primary-button" disabled={appointmentPaymentBusy} onClick={()=>void saveDepositRules()}>{appointmentPaymentBusy?'Saving…':'Save deposit rules'}</button>
          <div className="appointment-gateway-status"><b>Automatic gateway status</b><span>Provider: {appointmentPayment?.automation_provider||'Cashfree'} · {appointmentPayment?.automation_environment||'sandbox'} · {appointmentPayment?.automation_status||depositRules.gateway_status||'not connected'}</span><small>Automatic appointment-payment confirmation is enabled only after the merchant is connected in production and the signed webhook is verified.</small></div>
          {appointmentPaymentError&&<div className="cashfree-error" role="alert">{appointmentPaymentError}</div>}
        </div>}
        {section==='Team & permissions'&&<div className="team-management-panel"><p>Manage existing Hupera accounts in this workspace. New team members must create a Hupera account first; their access is limited to this business workspace.</p><div className="summary-line"><div><small>Your workspace role</small><b>{teamData.role||org.role||'Workspace member'}</b></div><div><small>Business workspace</small><b>{org.name||'—'}</b></div></div><div className="team-member-list">{(teamData.members||[]).map((member:any)=><div className="team-member-row" key={member.user_id}><span className="team-member-avatar">{String(member.name||member.email||'U').trim().charAt(0).toUpperCase()}</span><span className="team-member-identity"><b>{member.name||'Workspace member'}</b><small>{member.email||member.user_id}</small></span>{member.role==='owner'?<span className="team-role-owner">Owner</span>:<><select aria-label={'Role for '+(member.email||member.name)} value={member.role||'member'} disabled={!teamData.can_manage||teamBusy} onChange={e=>void changeTeamRole(member,e.target.value)}><option value="admin">Admin</option><option value="member">Member</option></select><button className="team-remove-button" disabled={!teamData.can_manage||teamBusy} onClick={()=>void removeTeamMember(member)}>Remove</button></>}</div>)}</div>{teamData.can_manage&&<div className="team-add-form"><h4>Add a team member</h4><label>Existing Hupera account email<input type="email" value={teamEmail} onChange={e=>setTeamEmail(e.target.value)} placeholder="teammate@company.com"/></label><label>Workspace role<select value={teamRole} onChange={e=>setTeamRole(e.target.value)}><option value="member">Member</option><option value="admin">Admin</option></select></label><button type="button" className="primary-button" disabled={teamBusy||!teamEmail.trim()} onClick={()=>void addTeamMember()}>{teamBusy?'Saving…':'Add team member'}</button></div>}{teamError&&<div className="cashfree-error" role="alert">{teamError}</div>}</div>}
        {section==='Notifications'&&<><p>Enable native Firebase push alerts on this Android device. Notifications are delivered to the app, not through browser alerts.</p><button className="primary-button" onClick={()=>void enableAlerts()}><Bell size={15}/> {alertsEnabled?'Re-register this device':'Enable device alerts'}</button><div className="summary-line"><div><small>Device permission</small><b>{nativePlatform?(pushPermission==='registered'?'Allowed · device registered':pushPermission==='granted'?'Allowed · registering':pushPermission==='denied'?'Blocked in Android settings':pushPermission==='registration_failed'?'Registration failed':pushPermission):typeof Notification!=='undefined'?Notification.permission:'Not supported'}</b>{!!pushError&&<small style={{color:'#dc2626',display:'block',marginTop:6,overflowWrap:'anywhere'}}>Details: {pushError}</small>}</div></div><div className="summary-line"><div><small>Email notifications</small><b>{preferences.email_notifications===false?'Off':'On'}</b></div><input type="checkbox" checked={preferences.email_notifications!==false} onChange={e=>setPreferences((old:any)=>({...old,email_notifications:e.target.checked}))}/></div><div className="summary-line"><div><small>Task alerts</small><b>{preferences.task_alerts===false?'Off':'On'}</b></div><input type="checkbox" checked={preferences.task_alerts!==false} onChange={e=>setPreferences((old:any)=>({...old,task_alerts:e.target.checked}))}/></div><button className="primary-button" disabled={saving} onClick={()=>onSave({},preferences)}>Save notification preferences</button></>}
        {section==='Google Calendar'&&<><p>Calendar integration status for this workspace.</p><div className="integration-state"><CalendarCheck/><div><b>{integrations.calendar?.connected_email?'Connected':'Not connected'}</b><small>{integrations.calendar?.connected_email||'No Google Calendar account is connected.'}</small></div></div></>}
        <div style={{marginTop:28,paddingTop:20,borderTop:'1px solid var(--settings-divider, #e5eaf1)'}}><h3 style={{marginTop:0}}>Account</h3><p>Sign out and clear the Hupera mobile session.</p><button className="danger-button" onClick={onLogout}><LogOut size={16}/> Logout</button></div>
      </div>
    </div>
  </section>;
}

function PatientPortal({patient:initialPatient,onLogout}:{patient:any;onLogout:()=>void}) {
  const [section,setSection]=useState<'Overview'|'Discover care'|'Appointments'|'Messages'|'Payments'|'Notifications'|'Profile'>('Overview');
  const [patient,setPatient]=useState<any>(initialPatient||{});
  const [portal,setPortal]=useState<any>({appointments:[],payments:[],conversations:[],messages:[],notifications:[]});
  const [portalLoading,setPortalLoading]=useState(true);
  const [portalError,setPortalError]=useState('');
  const [providers,setProviders]=useState<any[]>([]);
  const [directoryLoading,setDirectoryLoading]=useState(false);
  const [search,setSearch]=useState('');
  const [category,setCategory]=useState('All');
  const [notice,setNotice]=useState('');
  const [mobileMenu,setMobileMenu]=useState(false);
  const [selectedProvider,setSelectedProvider]=useState<any>(null);
  const [providerCatalog,setProviderCatalog]=useState<any>(null);
  const [providerLoading,setProviderLoading]=useState(false);
  const [bookingDate,setBookingDate]=useState(()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');});
  const [slots,setSlots]=useState<any[]>([]);
  const [slotsLoading,setSlotsLoading]=useState(false);
  const [bookingBusy,setBookingBusy]=useState(false);
  const [bookingDraft,setBookingDraft]=useState<any>({service_id:'',resource_id:'',starts_at:'',customer_name:initialPatient?.full_name||'',customer_phone:initialPatient?.phone||'',gender:'Prefer not to say',notes:''});
  const [profileDraft,setProfileDraft]=useState<any>({full_name:initialPatient?.full_name||'',phone:initialPatient?.phone||'',address:initialPatient?.address||'',government_id_type:initialPatient?.government_id_type||'',government_id_last4:initialPatient?.government_id_last4||''});
  const [profileBusy,setProfileBusy]=useState(false);
  const [activeConversationId,setActiveConversationId]=useState('');
  const [activeBookingId,setActiveBookingId]=useState('');
  const [messageDraft,setMessageDraft]=useState('');
  const [messageBusy,setMessageBusy]=useState(false);
  const [actionBusy,setActionBusy]=useState('');
  const categories=['All','Healthcare','Hospitals','Dental clinics','Diagnostics','Eye care','Specialists','Legal services','Business & professional','Beauty & wellness','Education & coaching','Home services','Other'];
  const nav=[['Overview',Home],['Discover care',Search],['Appointments',CalendarCheck],['Messages',MessageCircle],['Payments',CreditCard],['Notifications',Bell],['Profile',Users]] as const;
  const appointments=[...(portal.appointments||[])].sort((a:any,b:any)=>{const now=Date.now(),aTime=new Date(a.starts_at).getTime(),bTime=new Date(b.starts_at).getTime(),aFuture=aTime>=now,bFuture=bTime>=now;if(aFuture!==bFuture)return aFuture?-1:1;return aFuture?aTime-bTime:bTime-aTime;});
  const payments=portal.payments||[],conversations=portal.conversations||[],messages=portal.messages||[],notifications=portal.notifications||[];
  const refreshPortal=async()=>{
    setPortalError('');
    try{const data=await getPatientPortal();setPortal(data);if(data.patient){setPatient(data.patient);setProfileDraft({full_name:data.patient.full_name||'',phone:data.patient.phone||'',address:data.patient.address||'',government_id_type:data.patient.government_id_type||'',government_id_last4:data.patient.government_id_last4||''});if(!String(data.patient.full_name||'').trim()||!String(data.patient.phone||'').trim()||!String(data.patient.address||'').trim())setSection('Profile');}}
    catch(error){setPortalError(error instanceof Error?error.message:'Could not refresh your patient account.');}
    finally{setPortalLoading(false);}
  };
  useEffect(()=>{void refreshPortal();},[]);
  useEffect(()=>{
    let active=true;setDirectoryLoading(true);
    const timer=window.setTimeout(()=>{getPatientDirectory(search,category).then(data=>{if(active)setProviders(data.providers||[]);}).catch(error=>{if(active)setNotice(error instanceof Error?error.message:'Provider directory could not be loaded.');}).finally(()=>{if(active)setDirectoryLoading(false);});},220);
    return()=>{active=false;window.clearTimeout(timer);};
  },[search,category]);
  useEffect(()=>{
    if(!selectedProvider)return;
    let active=true;setProviderLoading(true);setProviderCatalog(null);setSlots([]);
    getPublicBooking(selectedProvider.workspace_id).then(data=>{
      if(!active)return;setProviderCatalog(data);
      const service=data.catalog?.services?.[0],people=data.catalog?.people||[];
      const person=people.find((x:any)=>Array.isArray(x.assigned_service_ids)&&x.assigned_service_ids.includes(service?.id))||people[0];
      setBookingDraft((old:any)=>({...old,service_id:service?.id||'',resource_id:person?.id||'',starts_at:'',customer_name:patient.full_name||old.customer_name||'',customer_phone:patient.phone||old.customer_phone||''}));
    }).catch(error=>{if(active)setNotice(error instanceof Error?error.message:'Could not load this provider’s appointment options.');}).finally(()=>{if(active)setProviderLoading(false);});
    return()=>{active=false;};
  },[selectedProvider?.workspace_id]);
  useEffect(()=>{
    if(!selectedProvider||!bookingDraft.service_id||!bookingDraft.resource_id||!bookingDate)return;
    let active=true;setSlotsLoading(true);setSlots([]);setBookingDraft((old:any)=>({...old,starts_at:''}));
    getPublicBooking(selectedProvider.workspace_id,bookingDate,bookingDraft.service_id,bookingDraft.resource_id).then(data=>{if(active)setSlots(data.slots||[]);}).catch(error=>{if(active)setNotice(error instanceof Error?error.message:'Could not load available appointment times.');}).finally(()=>{if(active)setSlotsLoading(false);});
    return()=>{active=false;};
  },[selectedProvider?.workspace_id,bookingDate,bookingDraft.service_id,bookingDraft.resource_id]);
  const serviceItems=providerCatalog?.catalog?.services||[];
  const peopleItems=(providerCatalog?.catalog?.people||[]).filter((person:any)=>!Array.isArray(person.assigned_service_ids)||!bookingDraft.service_id||person.assigned_service_ids.includes(bookingDraft.service_id));
  const selectedConversation=conversations.find((item:any)=>item.conversation_id===activeConversationId);
  const threadMessages=messages.filter((item:any)=>item.conversation_id===activeConversationId).sort((a:any,b:any)=>new Date(a.created_at).getTime()-new Date(b.created_at).getTime());
  const todayLocal=(()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');})();
  const formatDate=(value:any)=>value?new Date(value).toLocaleString('en-IN',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'}):'—';
  const openConversation=(booking:any)=>{
    const existing=conversations.find((item:any)=>item.organization_id===booking.organization_id&&item.channel==='patient_portal');
    setActiveConversationId(existing?.conversation_id||'');
    setActiveBookingId(booking.id);setSection('Messages');
  };
  const submitBooking=async()=>{
    if(!selectedProvider||!bookingDraft.service_id||!bookingDraft.resource_id||!bookingDraft.starts_at||!bookingDraft.customer_name.trim()||!bookingDraft.customer_phone.trim()||!String(patient.address||profileDraft.address||'').trim()){setNotice('Complete your name, mobile number and home address in Profile, then choose a department, specialist and appointment time.');setSection('Profile');return;}
    setBookingBusy(true);
    try{
      const result=await createPublicBooking(selectedProvider.workspace_id,{customer_name:bookingDraft.customer_name.trim(),customer_phone:bookingDraft.customer_phone.trim(),customer_email:patient.email,gender:bookingDraft.gender,starts_at:bookingDraft.starts_at,service_id:bookingDraft.service_id,resource_id:bookingDraft.resource_id,notes:bookingDraft.notes,whatsapp_opt_in:false});
      if(result.payment_required&&result.payment?.link_url){setNotice('Your slot is reserved temporarily. Complete payment to confirm the appointment.');try{await Browser.open({url:result.payment.link_url});}catch{setNotice('Your appointment was created, but the payment page could not open. You can continue from Payments.');}}
      else setNotice(result.message||'Your appointment request has been submitted.');
      await postPatientPortalAction('update_profile',{full_name:bookingDraft.customer_name.trim(),phone:bookingDraft.customer_phone.trim(),address:String(patient.address||profileDraft.address||'').trim()}).then(data=>setPatient(data.patient)).catch(()=>{});
      setSelectedProvider(null);setSection('Appointments');await refreshPortal();
    }catch(error){setNotice(error instanceof Error?error.message:'Could not submit your appointment. Please try again.');}
    finally{setBookingBusy(false);}
  };
  const cancelAppointment=async(booking:any)=>{
    if(!window.confirm('Cancel this appointment?'))return;
    setActionBusy(booking.id);
    try{await postPatientPortalAction('cancel_booking',{booking_id:booking.id,reason:'Cancelled by patient'});setNotice('Appointment cancelled.');await refreshPortal();}
    catch(error){setNotice(error instanceof Error?error.message:'Could not cancel this appointment.');}
    finally{setActionBusy('');}
  };
  const rescheduleAppointment=async(booking:any)=>{
    setActionBusy(booking.id);
    try{const result=await postPatientPortalAction('reschedule_link',{booking_id:booking.id});if(result.url)await Browser.open({url:result.url});else throw new Error('A secure reschedule link was not returned.');}
    catch(error){setNotice(error instanceof Error?error.message:'Could not open rescheduling.');}
    finally{setActionBusy('');}
  };
  const saveProfile=async()=>{
    setProfileBusy(true);
    try{const result=await postPatientPortalAction('update_profile',profileDraft);setPatient(result.patient);setNotice('Your patient profile has been updated.');}
    catch(error){setNotice(error instanceof Error?error.message:'Could not save your profile.');}
    finally{setProfileBusy(false);}
  };
  const sendMessage=async()=>{
    const booking=appointments.find((item:any)=>item.id===activeBookingId)||appointments.find((item:any)=>item.organization_id===selectedConversation?.organization_id);
    if(!booking||!messageDraft.trim()){setNotice('Choose an appointment and write a message first.');return;}
    setMessageBusy(true);
    try{const result=await postPatientPortalAction('send_message',{booking_id:booking.id,message:messageDraft.trim()});setActiveConversationId(result.conversation_id);setActiveBookingId(booking.id);setMessageDraft('');await refreshPortal();setNotice('Message sent to '+booking.provider_name+'.');}
    catch(error){setNotice(error instanceof Error?error.message:'Could not send your message.');}
    finally{setMessageBusy(false);}
  };
  const statusClass=(status:string)=>['confirmed','completed','paid','succeeded'].includes(String(status||'').toLowerCase())?'good':['cancelled','failed','declined'].includes(String(status||'').toLowerCase())?'bad':'pending';
  return <main className="patient-app-shell">
    <aside className={'patient-sidebar '+(mobileMenu?'open':'')}>
      <div className="patient-brand"><span className="patient-brand-icon"><Stethoscope size={20}/></span><span><b>Hupera <em>Care</em></b><small>YOUR HEALTH, CONNECTED</small></span></div>
      <div className="patient-side-caption">PERSONAL SPACE</div>
      <nav>{nav.map(([name,Icon])=><button key={name} className={'patient-nav-link '+(section===name?'active':'')} onClick={()=>{setSection(name);setMobileMenu(false);}}><Icon size={18}/><span>{name}</span>{name==='Notifications'&&notifications.length>0&&<i className="patient-nav-dot"/>}</button>)}</nav>
      <div className="patient-sidebar-bottom"><div className="patient-help-card"><ShieldCheck size={18}/><b>Your care, kept personal</b><small>Your account is linked to your verified email. Only your own appointments and conversations are shown.</small></div><button className="patient-signout" onClick={onLogout}><LogOut size={16}/> Sign out</button></div>
    </aside>
    <section className="patient-main">
      <header className="patient-topbar"><button className="patient-menu-toggle" onClick={()=>setMobileMenu(v=>!v)}><Activity size={19}/></button><div className="patient-breadcrumb">MY HEALTH <span>/</span> {section.toUpperCase()}</div><div className="patient-top-actions"><button className="patient-refresh" onClick={()=>void refreshPortal()} disabled={portalLoading}><RefreshCw size={15}/></button><span className="patient-secure-chip"><ShieldCheck size={14}/> Private account</span><span className="patient-avatar">{String(patient.full_name||patient.email||'P').trim().charAt(0).toUpperCase()}</span></div></header>
      <div className="patient-content">
        <div className="patient-welcome-row"><div><span className="patient-eyebrow">YOUR PERSONAL HEALTHSPACE</span><h1>{section==='Overview'?'Good to see you, '+(patient.full_name?.split(' ')[0]||'there')+'.':section}</h1><p>{section==='Overview'?'A calmer, clearer way to manage your healthcare journey.':section==='Discover care'?'Find a hospital, clinic or specialist and book an available time.':section==='Appointments'?'Your upcoming visits, booking history and appointment status.':section==='Messages'?'Private conversations with the hospitals and clinics you contact.':section==='Payments'?'Your consultation payments, receipts and transaction history.':section==='Notifications'?'Appointment updates, reminders and important account alerts.':'Your personal details and healthcare preferences.'}</p></div><span className="patient-date-chip"><CalendarDays size={15}/>{new Date().toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'})}</span></div>
        {portalError&&<div className="patient-inline-error" role="alert">{portalError}<button onClick={()=>void refreshPortal()}>Retry</button></div>}
        {section==='Overview'&&<>
          <section className="patient-hero-banner"><div className="patient-hero-copy"><span>YOUR HEALTH, ONE PLACE</span><h2>Find the right care.<br/><em>We’ll keep it organised.</em></h2><p>Discover verified hospitals and clinics, book appointments and keep your care conversations together.</p><button onClick={()=>setSection('Discover care')}>Find a hospital or clinic <ArrowUpRight size={16}/></button></div><div className="patient-hero-art"><div className="patient-hero-orbit"/><div className="patient-hero-icon"><Stethoscope size={56}/><b>+</b></div><div className="patient-float-note"><CalendarCheck size={17}/><span><b>Care made simpler</b><small>Bookings and updates together</small></span></div></div></section>
          <div className="patient-stat-grid">
            <button className="patient-stat-card" onClick={()=>setSection('Appointments')}><span className="patient-stat-icon"><CalendarCheck size={19}/></span><span><b>{appointments.length} appointments</b><small>Upcoming and past visits</small></span><ArrowUpRight size={16}/></button>
            <button className="patient-stat-card" onClick={()=>setSection('Messages')}><span className="patient-stat-icon"><MessageCircle size={19}/></span><span><b>{conversations.length} conversations</b><small>Messages from providers</small></span><ArrowUpRight size={16}/></button>
            <button className="patient-stat-card" onClick={()=>setSection('Payments')}><span className="patient-stat-icon"><CreditCard size={19}/></span><span><b>{payments.length} payments</b><small>Receipts and payment status</small></span><ArrowUpRight size={16}/></button>
            <button className="patient-stat-card" onClick={()=>setSection('Notifications')}><span className="patient-stat-icon"><Bell size={19}/></span><span><b>{notifications.length} updates</b><small>Care and booking alerts</small></span><ArrowUpRight size={16}/></button>
          </div>
          <section className="patient-discover-panel"><div className="patient-panel-heading"><div><span className="patient-eyebrow">CARE NEAR YOU</span><h2>Find your next care provider</h2><p>Only hospitals and clinics that have chosen to publish a booking profile appear here.</p></div><button className="patient-text-link" onClick={()=>setSection('Discover care')}>View directory <ArrowUpRight size={14}/></button></div><div className="patient-directory-preview">{providers.slice(0,3).map(provider=><button className="patient-provider-mini" key={provider.workspace_id} onClick={()=>setSelectedProvider(provider)}><span className="patient-provider-logo"><Stethoscope size={20}/></span><span><b>{provider.name}</b><small>{provider.location||'Location not provided'} · {provider.department_count} departments</small></span><ChevronRight size={17}/></button>)}{!providers.length&&!directoryLoading&&<div className="patient-directory-placeholder"><span><Stethoscope size={24}/></span><div><b>No providers published yet</b><small>Try another search, or check back as more providers join.</small></div></div>}</div></section>
        </>}
        {section==='Discover care'&&<section className="patient-discover-panel patient-directory-page"><div className="patient-panel-heading"><div><span className="patient-eyebrow">VERIFIED PROVIDER DIRECTORY</span><h2>Where would you like to go?</h2><p>Search by hospital, clinic, specialty or location.</p></div></div><div className="patient-search-wrap"><Search size={18}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search hospitals, doctors, specialties or location…"/></div><div className="patient-category-row">{categories.map(item=><button key={item} className={category===item?'active':''} onClick={()=>setCategory(item)}>{item}</button>)}</div>{directoryLoading?<div className="patient-loading"><span/>Finding available providers…</div>:providers.length?<div className="patient-provider-grid">{providers.map(provider=><article className="patient-provider-card" key={provider.workspace_id}><div className="patient-provider-card-top"><span className="patient-provider-logo">{provider.profile_image_url?<img src={provider.profile_image_url} alt=""/>:<Stethoscope size={23}/>}</span><span className="patient-verified"><ShieldCheck size={13}/> Listed by provider</span></div><h3>{provider.name}</h3><p>{provider.description||'Healthcare provider offering appointment-based consultations.'}</p><div className="patient-provider-meta"><span><Users size={14}/>{provider.specialist_count} specialists</span><span><CalendarCheck size={14}/>{provider.department_count} departments</span></div><div className="patient-provider-location">{provider.location||'Location not provided'}</div><div className="patient-provider-card-bottom"><span>{provider.starting_price!==null&&provider.starting_price!==undefined?'From ₹'+Number(provider.starting_price).toLocaleString('en-IN'):'Fees on enquiry'}</span><button onClick={()=>setSelectedProvider(provider)}>View & book <ArrowUpRight size={15}/></button></div></article>)}</div>:<div className="patient-directory-placeholder"><span><Search size={24}/></span><div><b>No matching providers found</b><small>Try a different hospital name, specialty or location.</small></div></div>}</section>}
        {section==='Appointments'&&<section className="patient-list-panel"><div className="patient-panel-heading"><div><span className="patient-eyebrow">YOUR VISITS</span><h2>Appointments</h2><p>Book, review, message or manage your appointments.</p></div><button className="patient-action-primary" onClick={()=>setSection('Discover care')}><Plus size={15}/> Book appointment</button></div>{portalLoading?<div className="patient-loading"><span/>Loading your appointments…</div>:appointments.length?<div className="patient-appointment-list">{appointments.map((booking:any)=><article className="patient-appointment-card" key={booking.id}><div className="patient-appointment-date"><b>{new Date(booking.starts_at).toLocaleDateString('en-IN',{day:'2-digit'})}</b><small>{new Date(booking.starts_at).toLocaleDateString('en-IN',{month:'short'})}</small></div><div className="patient-appointment-info"><div className="patient-appointment-title"><h3>{booking.provider_name}</h3><span className={'patient-status '+statusClass(booking.status)}>{booking.status}</span></div><p>{booking.service_name||booking.title} {booking.specialist_name?'· '+booking.specialist_name:''}</p><small><Clock3 size={13}/>{formatDate(booking.starts_at)} · Ref {booking.reference_code}</small><small>{booking.location||'Contact provider for location'}</small><div className="patient-appointment-actions"><button onClick={()=>openConversation(booking)}><MessageCircle size={14}/> Message provider</button>{!['cancelled','completed'].includes(String(booking.status).toLowerCase())&&<button disabled={actionBusy===booking.id} onClick={()=>void rescheduleAppointment(booking)}><RefreshCw size={14}/> Reschedule</button>}{!['cancelled','completed'].includes(String(booking.status).toLowerCase())&&<button className="patient-cancel-link" disabled={actionBusy===booking.id} onClick={()=>void cancelAppointment(booking)}>Cancel</button>}</div></div></article>)}</div>:<div className="patient-empty-state"><CalendarCheck size={28}/><h3>No appointments yet</h3><p>Find a provider and choose a time that works for you.</p><button onClick={()=>setSection('Discover care')}>Find a provider <ArrowUpRight size={15}/></button></div>}</section>}
        {section==='Messages'&&<section className="patient-messages-panel"><div className="patient-panel-heading"><div><span className="patient-eyebrow">CARE CONVERSATIONS</span><h2>Your messages</h2><p>Messages stay linked to your appointments and verified patient email.</p></div></div><div className="patient-chat-layout"><aside className="patient-chat-list">{conversations.map((conversation:any)=><button key={conversation.conversation_id} className={activeConversationId===conversation.conversation_id?'active':''} onClick={()=>{setActiveConversationId(conversation.conversation_id);setActiveBookingId(appointments.find((x:any)=>x.organization_id===conversation.organization_id)?.id||'');}}><span className="patient-chat-avatar"><Stethoscope size={16}/></span><span><b>{conversation.provider_name}</b><small>{conversation.last_message||'Open conversation'}</small></span></button>)}{!conversations.length&&<div className="patient-chat-empty">Your provider conversations will appear here after your first message.</div>}</aside><div className="patient-chat-thread"><div className="patient-chat-top"><span className="patient-chat-avatar"><MessageCircle size={16}/></span><span><b>{selectedConversation?.provider_name||'Message a provider'}</b><small>{selectedConversation?'Private appointment conversation':'Choose an appointment below to start'}</small></span></div><div className="patient-chat-messages">{threadMessages.map((message:any)=><div key={message.id} className={'patient-chat-bubble '+(message.sender_type==='customer'?'out':'in')}><p>{message.content}</p><small>{formatDate(message.created_at)}</small></div>)}{!threadMessages.length&&<div className="patient-chat-empty">Select a conversation or start one from an appointment.</div>}</div><div className="patient-chat-compose"><input value={messageDraft} onChange={e=>setMessageDraft(e.target.value)} placeholder="Write a message to your provider…"/><button disabled={messageBusy||!messageDraft.trim()||(!activeBookingId&&!selectedConversation)} onClick={()=>void sendMessage()}><Send size={17}/></button></div></div></div><div className="patient-start-chat"><b>Start a conversation</b>{appointments.filter((x:any)=>!['cancelled','completed'].includes(String(x.status).toLowerCase())).map((booking:any)=><button key={booking.id} onClick={()=>{openConversation(booking);setActiveBookingId(booking.id);}}>{booking.provider_name} · {booking.service_name||booking.title}<MessageCircle size={14}/></button>)}</div></section>}
        {section==='Payments'&&<section className="patient-list-panel"><div className="patient-panel-heading"><div><span className="patient-eyebrow">TRANSACTION HISTORY</span><h2>Payments & receipts</h2><p>Payments associated with your healthcare appointments.</p></div></div>{payments.length?<div className="patient-payment-list">{payments.map((payment:any)=><article className="patient-payment-row" key={payment.id}><span className="patient-payment-icon"><CreditCard size={19}/></span><span><b>{payment.provider_name}</b><small>{payment.reference_code} · {payment.payment_kind||'full'} payment · {formatDate(payment.created_at)}</small></span><strong>₹{Number(payment.amount||0).toLocaleString('en-IN')}</strong><span className={'patient-status '+statusClass(payment.status)}>{payment.status}</span>{payment.payment_link_url&&payment.status!=='paid'&&<button onClick={()=>void Browser.open({url:payment.payment_link_url})}>Complete payment <ArrowUpRight size={14}/></button>}</article>)}</div>:<div className="patient-empty-state"><CreditCard size={28}/><h3>No payment records yet</h3><p>Payment details will appear here when an appointment requires a deposit or online payment.</p></div>}</section>}
        {section==='Notifications'&&<section className="patient-list-panel"><div className="patient-panel-heading"><div><span className="patient-eyebrow">IMPORTANT UPDATES</span><h2>Notifications</h2><p>Appointment and provider message activity linked to your account.</p></div></div>{notifications.length?<div className="patient-notification-list">{notifications.map((item:any)=><article key={item.id} className="patient-notification-row"><span className="patient-notification-icon">{item.kind==='message'?<MessageCircle size={18}/>:<CalendarCheck size={18}/>}</span><span><b>{item.title}</b><small>{item.body}</small><small>{formatDate(item.created_at)}</small></span></article>)}</div>:<div className="patient-empty-state"><Bell size={28}/><h3>You’re all caught up</h3><p>Appointment confirmations, changes and provider messages will appear here.</p></div>}</section>}
        {section==='Profile'&&<section className="patient-list-panel patient-profile-panel"><div className="patient-panel-heading"><div><span className="patient-eyebrow">ACCOUNT DETAILS</span><h2>Your patient profile</h2><p>Your verified email is the key used to find your appointment history.</p></div></div><div className="patient-profile-form"><label>Full name<input value={profileDraft.full_name||''} onChange={e=>setProfileDraft((old:any)=>({...old,full_name:e.target.value}))} placeholder="Your full name"/></label><label>Verified email<input value={patient.email||''} disabled/><small>This email cannot be changed here because it identifies your patient records.</small></label><label>Phone number<input type="tel" value={profileDraft.phone||''} onChange={e=>setProfileDraft((old:any)=>({...old,phone:e.target.value}))} placeholder="+91…"/></label><label>Home address<textarea value={profileDraft.address||''} onChange={e=>setProfileDraft((old:any)=>({...old,address:e.target.value}))} placeholder="House / street, area, city, state, PIN code" rows={3}/></label><div className="patient-optional-id"><b>Optional identity verification</b><small>Not required to book. For privacy, Hupera stores only the ID type and last four digits—not your complete government ID number.</small><label>Government ID type<select value={profileDraft.government_id_type||''} onChange={e=>setProfileDraft((old:any)=>({...old,government_id_type:e.target.value}))}><option value="">Skip for now</option><option value="Aadhaar">Aadhaar</option><option value="Passport">Passport</option><option value="Driving licence">Driving licence</option><option value="Voter ID">Voter ID</option><option value="Other">Other</option></select></label><label>Last four digits<input inputMode="numeric" maxLength={4} value={profileDraft.government_id_last4||''} onChange={e=>setProfileDraft((old:any)=>({...old,government_id_last4:e.target.value.replace(/\\D/g,'').slice(0,4)}))} placeholder="Optional"/></label></div><button className="patient-action-primary" disabled={profileBusy||!String(profileDraft.full_name||'').trim()||!String(profileDraft.phone||'').trim()||!String(profileDraft.address||'').trim()} onClick={()=>void saveProfile()}>{profileBusy?'Saving…':'Save profile'}</button></div><div className="patient-profile-note"><ShieldCheck size={17}/> Your patient account is separate from hospital admin accounts. A hospital can see only the booking and messages you send to that hospital.</div></section>}
      </div>
      <footer className="patient-footer"><span>Hupera Care · Your healthcare companion</span><span>Private by design · {patient.email}</span></footer>
    </section>
    {selectedProvider&&<div className="patient-modal-backdrop" role="presentation" onClick={()=>setSelectedProvider(null)}><section className="patient-booking-modal" role="dialog" aria-modal="true" aria-label="Book an appointment" onClick={e=>e.stopPropagation()}><div className="patient-modal-heading"><div><span className="patient-eyebrow">BOOK AN APPOINTMENT</span><h2>{selectedProvider.name}</h2><p>{selectedProvider.location||'Location not provided'}</p></div><button className="patient-modal-close" onClick={()=>setSelectedProvider(null)}><X size={19}/></button></div>{providerLoading?<div className="patient-loading"><span/>Loading available departments and specialists…</div>:providerCatalog?<div className="patient-booking-form"><label>Department / service<select value={bookingDraft.service_id} onChange={e=>setBookingDraft((old:any)=>({...old,service_id:e.target.value,resource_id:'',starts_at:''}))}><option value="">Select a department</option>{serviceItems.map((item:any)=><option key={item.id} value={item.id}>{item.name}{item.price!==null&&item.price!==undefined?' · ₹'+Number(item.price).toLocaleString('en-IN'):''}</option>)}</select></label><label>Doctor / specialist<select value={bookingDraft.resource_id} onChange={e=>setBookingDraft((old:any)=>({...old,resource_id:e.target.value,starts_at:''}))}><option value="">Select a specialist</option>{peopleItems.map((item:any)=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Appointment date<input type="date" min={todayLocal} value={bookingDate} onChange={e=>setBookingDate(e.target.value)}/></label><div className="patient-slot-heading"><b>Available times</b><small>{slotsLoading?'Checking live availability…':slots.length+' slots available'}</small></div>{slotsLoading?<div className="patient-loading"><span/>Checking live availability…</div>:slots.length?<div className="patient-slot-grid">{slots.map((slot:any)=><button key={slot.starts_at} className={bookingDraft.starts_at===slot.starts_at?'selected':''} onClick={()=>setBookingDraft((old:any)=>({...old,starts_at:slot.starts_at}))}>{slot.label}</button>)}</div>:<div className="patient-no-slots">No available times for this selection. Choose another date or specialist.</div>}<label>Your full name<input value={bookingDraft.customer_name||''} onChange={e=>setBookingDraft((old:any)=>({...old,customer_name:e.target.value}))} placeholder="Full name"/></label><label>Phone number<input value={bookingDraft.customer_phone||''} onChange={e=>setBookingDraft((old:any)=>({...old,customer_phone:e.target.value}))} placeholder="+91…"/></label><label>Gender<select value={bookingDraft.gender} onChange={e=>setBookingDraft((old:any)=>({...old,gender:e.target.value}))}><option>Prefer not to say</option><option>Female</option><option>Male</option><option>Other</option></select></label><label>Note for the provider (optional)<textarea value={bookingDraft.notes||''} onChange={e=>setBookingDraft((old:any)=>({...old,notes:e.target.value}))} rows={2} placeholder="Share a short note about your visit"/></label><div className="patient-booking-email"><ShieldCheck size={15}/> Confirmation will be sent to {patient.email}</div><button className="patient-action-primary patient-book-submit" onClick={()=>void submitBooking()} disabled={bookingBusy||!bookingDraft.starts_at||!bookingDraft.service_id||!bookingDraft.resource_id||!bookingDraft.customer_name.trim()||!bookingDraft.customer_phone.trim()}>{bookingBusy?'Submitting…':'Confirm appointment request'} <ArrowUpRight size={16}/></button></div>:<div className="patient-empty-state"><h3>Booking is not available yet</h3><p>This provider has not published active departments and specialist schedules.</p></div>}</section></div>}
    {notice&&<div className="patient-toast" role="status">{notice}<button onClick={()=>setNotice('')}><X size={15}/></button></div>}
  </main>;
}

function App() {
  const [authenticated, setAuthenticated] = useState(false);
  const [checking, setChecking] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'admin'|'patient'>(() => { try { return localStorage.getItem('hupera-healthcare-mode') === 'patient' ? 'patient' : 'admin'; } catch { return 'admin'; } });
  const [authView, setAuthView] = useState<'welcome'|'login'|'signup'>('welcome');
  const [patientAuthenticated,setPatientAuthenticated]=useState(false);
  const [patient,setPatient]=useState<any>(null);
  const [patientEmail,setPatientEmail]=useState('');
  const [patientChallengeId,setPatientChallengeId]=useState('');
  const [patientOtp,setPatientOtp]=useState('');
  const [patientAuthStep,setPatientAuthStep]=useState<'email'|'otp'>('email');
  const [adminEmail,setAdminEmail]=useState('');
  const [adminChallengeId,setAdminChallengeId]=useState('');
  const [adminOtp,setAdminOtp]=useState('');
  const [adminAuthStep,setAdminAuthStep]=useState<'email'|'otp'>('email');
  const [signupStep,setSignupStep]=useState<'details'|'otp'>('details');
  const [signupOwnerName,setSignupOwnerName]=useState('');
  const [signupBusinessName,setSignupBusinessName]=useState('');
  const [signupIndustry,setSignupIndustry]=useState('hospital');
  const [signupPhone,setSignupPhone]=useState('');
  const [signupWebsite,setSignupWebsite]=useState('');
  const [signupDescription,setSignupDescription]=useState('');

  const processingCode = useRef(false);
  const callbackSucceeded = useRef(false);

  useEffect(() => {
    let mounted = true;
    let listener: { remove: () => Promise<void> } | null = null;

    const handleAppUrl = async (url: string) => {
      try {
        const callback = new URL(url);

        if (callback.protocol === 'hupera:' && callback.hostname === 'payment') {
          const orderId=callback.searchParams.get('order_id')||'';
          if(orderId){
            (window as any).__huperaPendingPaymentOrderId=orderId;
            window.dispatchEvent(new CustomEvent('hupera:cashfree-return',{detail:{orderId}}));
          }
          try { await Browser.close(); } catch {}
          return;
        }
        if (callback.protocol !== 'hupera:' || callback.hostname !== 'auth') return;

        const code = callback.searchParams.get('code');
        const callbackError = callback.searchParams.get('error');

        if (callbackError) {
          throw new Error(
            callback.searchParams.get('error_description') ||
            callbackError
          );
        }

        if (!code || processingCode.current) return;

        processingCode.current = true;

        if (mounted) {
          setLoading(true);
          setError('');
        }

        // Exchange the one-time login code for the app session.
        await exchangeMobileCode(code);

        callbackSucceeded.current = true;

        if (mounted) {
          setAuthenticated(true);
          setError('');
        }

        // Close the browser only after successful login.
        try {
          await Browser.close();
        } catch {
          // The browser may already have closed.
        }
      } catch (err) {
        processingCode.current = false;

        if (mounted) {
          setAuthenticated(false);
          setError(
            err instanceof Error
              ? err.message
              : 'Mobile login failed. Please try again.'
          );
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    };

    const initialize = async () => {
      try {
        // Register the callback listener before checking the launch URL.
        listener = await CapacitorApp.addListener(
          'appUrlOpen',
          ({ url }) => {
            void handleAppUrl(url);
          }
        );

        // Handle the case where Android launches the app directly
        // through hupera://auth?code=...
        const launch = await CapacitorApp.getLaunchUrl();

        if (launch?.url) {
          await handleAppUrl(launch.url);
        }

        // Mobile access tokens are memory-only. Every fresh app launch starts signed out.
        if (mounted && !callbackSucceeded.current && !processingCode.current) {
          setAuthenticated(false);
          setPatientAuthenticated(false);
          setPatient(null);
        }
      } catch (err) {
        if (mounted && !callbackSucceeded.current) {
          setAuthenticated(false);
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to check your login session.'
          );
        }
      } finally {
        if (mounted) {
          setChecking(false);
        }
      }
    };

    const logout = async () => {
      await Promise.all([clearToken(),logoutPatient()]);
      try {
        localStorage.removeItem('hupera_mobile_access_token');
        localStorage.removeItem('hupera_access_token');
      } catch {
        // Secure device tokens are cleared above.
      }
      processingCode.current = false;
      callbackSucceeded.current = false;
      if (mounted) {
        setAuthenticated(false);
        setPatientAuthenticated(false);
        setPatient(null);
        setError('');
      }
    };

    window.addEventListener('hupera-logout', logout);

    void initialize();

    return () => {
      mounted = false;
      window.removeEventListener('hupera-logout', logout);

      if (listener) {
        void listener.remove();
      }
    };
  }, []);

  const handleLogin = async () => {
    setError('');
    setLoading(true);
    try {
      if (mode === 'patient') {
        if (patientAuthStep === 'email') {
          const result = await sendPatientOtp(patientEmail);
          setPatientChallengeId(result.challenge_id);
          setPatientAuthStep('otp');
          setError('A six-digit verification code has been sent to your email.');
        } else {
          const result = await verifyPatientOtp(patientEmail,patientChallengeId,patientOtp);
          setPatient(result.patient);
          setPatientAuthenticated(true);
          setPatientOtp('');
          setError('');
        }
        return;
      }
      if (adminAuthStep === 'email') {
        const result = await sendOtp(adminEmail);
        setAdminChallengeId(result.challengeId);
        setAdminAuthStep('otp');
        setError('A six-digit Hupera verification code has been sent to your email.');
      } else {
        await verifyOtp(adminEmail,adminChallengeId,adminOtp);
        setAuthenticated(true);
        setAdminOtp('');
        setError('');
      }
    } catch (err) {
      setError(err instanceof Error?err.message:'Unable to continue securely. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async () => {
    setError('');setLoading(true);
    try {
      if(signupStep==='details'){
        if(!signupOwnerName.trim()||!signupBusinessName.trim()||!adminEmail.trim()||!signupPhone.trim())throw new Error('Enter your name, business name, email and mobile number.');
        const result=await sendAdminSignupCode(adminEmail);
        setAdminChallengeId(result.challengeId);setSignupStep('otp');
        setError('Verification code sent. Enter it to create your provider workspace.');
      }else{
        const result=await completeAdminSignup({email:adminEmail,challengeId:adminChallengeId,otp:adminOtp,ownerName:signupOwnerName,businessName:signupBusinessName,industry:signupIndustry,businessPhone:signupPhone,website:signupWebsite,description:signupDescription});
        setAuthenticated(true);setAdminOtp('');setError('');
      }
    }catch(err){setError(err instanceof Error?err.message:'Provider registration failed. Please try again.');}
    finally{setLoading(false);}
  };

  if (checking) return <main className="health-auth-shell"><div className="health-auth-brand"><span className="health-brand-mark"><Stethoscope size={22}/></span><span><b>Hupera <span>Care</span></b><small>SECURE HEALTHCARE ACCESS</small></span></div><div className="health-auth-layout"><div className="health-auth-card"><span className="health-eyebrow">SECURE SESSION</span><h2>Preparing your experience</h2><p className="health-auth-sub">Checking your secure sign-in and loading your account.</p><div className="health-loading-track"><span/></div></div></div></main>;

  if (patientAuthenticated && patient) {
    return <PatientPortal patient={patient} onLogout={() => window.dispatchEvent(new Event('hupera-logout'))} />;
  }
  if (authenticated) return <WorkspaceApp />;

  return (
    <main className="health-auth-shell"><div className="health-auth-glow glow-a"/><div className="health-auth-glow glow-b"/>
      <header className="health-auth-brand"><span className="health-brand-mark"><Stethoscope size={22}/></span><span><b>Hupera<span>Care</span></b><small>HEALTHCARE, CONNECTED</small></span></header>
      <section className="health-auth-layout"><div className="health-auth-story"><span className="health-eyebrow">A BETTER WAY TO ACCESS CARE</span><h1>Healthcare that<br/><em>moves with you.</em></h1><p>One connected destination for hospitals, dental clinics, doctors and the people who need them.</p><div className="health-feature-list"><div><span><ShieldCheck size={18}/></span><b>Trusted provider discovery</b></div><div><span><CalendarCheck size={18}/></span><b>Simpler appointment journeys</b></div><div><span><Users size={18}/></span><b>One platform, two experiences</b></div></div><div className="health-auth-caption">CARE, CONNECTED. BUILT AROUND YOU.</div></div>
      <div className="health-auth-card"><div className="health-auth-card-top"><span className="health-eyebrow">WELCOME TO HUPERA CARE</span><span className="health-secure"><ShieldCheck size={14}/> Secure access</span></div>
        <h2>{authView==='welcome'?'Choose your experience':authView==='login'?'Welcome back':'Create your account'}</h2><p className="health-auth-sub">{authView==='welcome'?'Select how you want to use the healthcare platform.':authView==='login'?'Continue to your secure account sign in.':'Choose your account type to get started.'}</p>
        <div className="health-mode-options"><button className={mode==='admin'?'selected':''} onClick={()=>{setMode('admin');try{localStorage.setItem('hupera-healthcare-mode','admin')}catch{}}}><span className="health-mode-icon"><Activity size={20}/></span><span><b>Admin / Healthcare provider</b><small>Manage your hospital, clinic, doctors and appointments</small></span><span className="health-radio"/></button>
        <button className={mode==='patient'?'selected':''} onClick={()=>{setMode('patient');try{localStorage.setItem('hupera-healthcare-mode','patient')}catch{}}}><span className="health-mode-icon patient"><Users size={20}/></span><span><b>Patient / User</b><small>Discover providers and manage your care journey</small></span><span className="health-radio"/></button></div>
        {mode==='patient'&&<div className="health-patient-auth-fields"><label>Email address<input type="email" value={patientEmail} onChange={e=>setPatientEmail(e.target.value)} placeholder="you@example.com" autoComplete="email"/></label>{patientAuthStep==='otp'&&<label>6-digit verification code<input inputMode="numeric" maxLength={6} value={patientOtp} onChange={e=>setPatientOtp(e.target.value.replace(/\D/g,'').slice(0,6))} placeholder="Enter code from email" autoComplete="one-time-code"/></label>}</div>}
        {mode==='admin'&&authView!=='signup'&&<div className="health-patient-auth-fields"><label>Hupera account email<input type="email" value={adminEmail} onChange={e=>setAdminEmail(e.target.value)} placeholder="you@business.com" autoComplete="username"/></label>{adminAuthStep==='otp'&&<label>6-digit verification code<input inputMode="numeric" maxLength={6} value={adminOtp} onChange={e=>setAdminOtp(e.target.value.replace(/\D/g,'').slice(0,6))} placeholder="Enter code from Hupera email" autoComplete="one-time-code"/></label>}</div>}
        {mode==='admin'&&authView==='signup'&&<div className="health-patient-auth-fields"><label>Owner / contact name<input value={signupOwnerName} onChange={e=>setSignupOwnerName(e.target.value)} placeholder="Your full name"/></label><label>Business / provider name<input value={signupBusinessName} onChange={e=>setSignupBusinessName(e.target.value)} placeholder="Hospital, clinic or business name"/></label><label>Business category<select value={signupIndustry} onChange={e=>setSignupIndustry(e.target.value)}><option value="hospital">Hospital</option><option value="clinic">Clinic</option><option value="dental_clinic">Dental clinic</option><option value="diagnostics">Diagnostics</option><option value="eye_care">Eye care</option><option value="legal">Legal / Advocate</option><option value="professional">Business & professional</option><option value="wellness">Beauty & wellness</option><option value="education">Education & coaching</option><option value="home_services">Home services</option><option value="other">Other</option></select></label><label>Mobile number<input type="tel" value={signupPhone} onChange={e=>setSignupPhone(e.target.value)} placeholder="+91 mobile number"/></label><label>Email address<input type="email" value={adminEmail} onChange={e=>setAdminEmail(e.target.value)} placeholder="you@business.com" autoComplete="email"/></label>{signupStep==='details'&&<><label>Website (optional)<input value={signupWebsite} onChange={e=>setSignupWebsite(e.target.value)} placeholder="https://"/></label><label>Short business description (optional)<textarea rows={2} value={signupDescription} onChange={e=>setSignupDescription(e.target.value)} placeholder="What services do you provide?"/></label></>}{signupStep==='otp'&&<label>6-digit email verification code<input inputMode="numeric" maxLength={6} value={adminOtp} onChange={e=>setAdminOtp(e.target.value.replace(/\D/g,'').slice(0,6))} placeholder="Enter verification code" autoComplete="one-time-code"/></label>}</div>}
        <button className="health-primary-action" onClick={()=>{if(mode==='admin'&&authView==='signup'){void handleSignup();}else{setAuthView('login');void handleLogin();}}} disabled={loading||(mode==='patient'&&(patientAuthStep==='email'?!patientEmail.trim():patientOtp.length!==6))||(mode==='admin'&&authView==='signup'?(signupStep==='details'?(!signupOwnerName.trim()||!signupBusinessName.trim()||!adminEmail.trim()||!signupPhone.trim()):adminOtp.length!==6):(mode==='admin'&&(adminAuthStep==='email'?!adminEmail.trim():adminOtp.length!==6)))}>{loading?'Please wait…':mode==='admin'&&authView==='signup'?(signupStep==='details'?'Send registration code':'Create provider workspace'):mode==='admin'?(adminAuthStep==='email'?'Send Hupera sign-in code':'Verify & enter Admin workspace'):patientAuthStep==='email'?'Send secure verification code':'Verify & enter Patient Space'} <ArrowUpRight size={17}/></button>
        {mode==='patient'&&<><p className="health-patient-note">Patient sign-in is separate from Hupera business accounts. Your email is verified before personal records are shown.</p>{patientAuthStep==='otp'&&<button className="health-text-action" onClick={()=>{setPatientAuthStep('email');setPatientOtp('');setPatientChallengeId('');setError('');}}>Use a different email address</button>}</>}
        {mode==='admin'&&<><p className="health-patient-note">Use the same Hupera account you use on the website. Your hospital workspace, settings and appointments sync automatically.</p>{adminAuthStep==='otp'&&<button className="health-text-action" onClick={()=>{setAdminAuthStep('email');setAdminOtp('');setAdminChallengeId('');setError('');}}>Use a different Hupera account</button>}</>}
        {authView==='login'&&mode==='admin'&&<button className="health-text-action" onClick={()=>setAuthView('signup')}>New healthcare provider? <b>Sign up</b></button>}
        {authView==='signup'&&<><p className="health-patient-note">Create your workspace once. You can add departments, doctors, services, schedules, payments and team members after sign-in.</p><button className="health-text-action" onClick={()=>{setAuthView('login');setSignupStep('details');setAdminOtp('');setAdminChallengeId('');setError('');}}>Already registered? <b>Sign in</b></button></>}
        {error&&<p className="health-auth-error" role="alert">{error}</p>}<div className="health-auth-bottom"><span>Protected account access</span><span>Privacy-first experience</span></div></div></section>
      <footer className="health-auth-footer"><span>Hupera Care · A unified healthcare platform</span><span>Android · iOS · Tablet</span></footer></main>
  );
}

export default App;
