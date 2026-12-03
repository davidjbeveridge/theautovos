(() => {
 const demo=document.body.dataset.mode==='demo';
 const serviceIds=['tint','ppf','ceramic','windshield','general'];
 const store={get(k){try{return sessionStorage.getItem(k);}catch{return null;}},set(k,v){try{sessionStorage.setItem(k,v);}catch{}}};
 let source={};try{source=JSON.parse(store.get('av-source')||'null')||{};}catch{}
 if(!source.landing){source={landing:location.pathname};const search=new URLSearchParams(location.search);for(const k of ['utm_source','utm_medium','utm_campaign','utm_content','utm_term']){const v=search.get(k);if(v&&/^[a-zA-Z0-9_-]{1,64}$/.test(v))source[k]=v;}try{const host=new URL(document.referrer).hostname;if(host!==location.hostname)source.referrer=host;}catch{}store.set('av-source',JSON.stringify(source));}
 // Use the published route, never visitor query strings, fragments or unknown paths.
 let analyticsPage;try{const url=new URL(document.querySelector('link[rel="canonical"]')?.href);if(url.origin===location.origin){url.search='';url.hash='';analyticsPage=url;}}catch{}
 const safeReferrer=['google.com','www.google.com','bing.com','www.bing.com','facebook.com','www.facebook.com','instagram.com','www.instagram.com','youtube.com','www.youtube.com'].includes(source.referrer?.toLowerCase())?'https://'+source.referrer.toLowerCase()+'/':'';
 const choice=document.querySelector('#analytics-choice');
 const consentKey='av-tracking-choices';
 const adsDenied={ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'};
 let choices=readChoices(), ga4={}, analyticsAllowed=false, loadedId='', gaClientId='', gaSessionId='';
 function readChoices(){
  try{const saved=JSON.parse(localStorage.getItem(consentKey));if(saved?.analytics)return saved;}catch{}
  const legacy=store.get('av-analytics');
  return legacy?{analytics:legacy==='yes'?'granted':'denied',advertising:'denied',matching:'denied'}:null;
 }
 function event(name,extra={}){if(demo||!analyticsAllowed)return;const safeSource=['google','bing','facebook','instagram','youtube'].includes(source.utm_source?.toLowerCase())?source.utm_source.toLowerCase():undefined;const safeMedium=['organic','referral','social','email','direct'].includes(source.utm_medium?.toLowerCase())?source.utm_medium.toLowerCase():undefined;const data={page_path:analyticsPage.pathname,page_location:analyticsPage.href,page_referrer:safeReferrer,traffic_source:safeSource,traffic_medium:safeMedium,service:serviceIds.includes(document.body.dataset.service)?document.body.dataset.service:undefined,...extra};window.gtag?.('event',name,data);}
 function stopAnalytics(){
  if(!loadedId)return;
  analyticsAllowed=false;
  window['ga-disable-'+loadedId]=true;
  gaClientId='';
  gaSessionId='';
  window.gtag('consent','update',{analytics_storage:'denied',...adsDenied});
  const cookies=['_ga','_ga_'+loadedId.slice(2)];
  for(const name of cookies){
   document.cookie=name+'=; Max-Age=0; Path=/; SameSite=Lax';
   document.cookie=name+'=; Max-Age=0; Path=/; Domain='+location.hostname+'; SameSite=Lax';
  }
 }
 function syncAnalytics(){
  const id=ga4.measurement_id;
  if(demo||!analyticsPage||choices?.analytics!=='granted'||!ga4.enabled||!/^G-[A-Z0-9]+$/.test(id)){
   if(analyticsAllowed)stopAnalytics();
   return;
  }
  if(analyticsAllowed&&loadedId===id)return;
  if(loadedId&&loadedId!==id)stopAnalytics();
  const consent={analytics_storage:'granted',...adsDenied};
  window['ga-disable-'+id]=false;
  const firstLoad=!loadedId;
  if(firstLoad){
   window.dataLayer=window.dataLayer||[];
   window.gtag=function(){window.dataLayer.push(arguments);};
   window.gtag('consent','default',consent);
   window.gtag('js',new Date());
  }else{
   window.gtag('consent','update',consent);
  }
  if(loadedId!==id){
   window.gtag('config',id,{send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,page_location:analyticsPage.href,page_referrer:safeReferrer});
  }
  loadedId=id;
  if(firstLoad){
   const script=document.createElement('script');
   script.src='https://www.googletagmanager.com/gtag/js?id='+id;
   script.async=true;
   document.head.append(script);
  }
  analyticsAllowed=true;
  window.gtag('get',id,'client_id',value=>{if(analyticsAllowed&&loadedId===id&&/^\d{1,20}\.\d{1,20}$/.test(value))gaClientId=value;});
  window.gtag('get',id,'session_id',value=>{if(analyticsAllowed&&loadedId===id&&/^\d{1,15}$/.test(value))gaSessionId=String(value);});
  event('page_view');
  if(document.body.dataset.service)event('service_view');
 }
 window.__avSetAnalyticsConfig=config=>{ga4=config||{};syncAnalytics();};
 window.addEventListener('storage',ev=>{
  if(ev.key!==consentKey&&ev.key!==null)return;
  choices=readChoices();
  syncAnalytics();
 });
 if(choice){
  if(!choices)choice.hidden=false;
  document.querySelectorAll('[data-analytics-choice]').forEach(button=>button.addEventListener('click',()=>{
   for(const input of choice.querySelectorAll('[data-choice]'))input.checked=choices?.[input.dataset.choice]==='granted';
   choice.hidden=false;
   choice.querySelector('button').focus();
  }));
  choice.querySelectorAll('[data-consent]').forEach(button=>button.addEventListener('click',()=>{
   const mode=button.dataset.consent;
   const granted=key=>mode==='save'&&Boolean(choice.querySelector('[data-choice="'+key+'"]')?.checked);
   const analytics=mode==='yes'||granted('analytics')?'granted':'denied';
   choices={analytics,advertising:granted('advertising')?'granted':'denied',matching:granted('matching')?'granted':'denied'};
   store.set('av-analytics',analytics==='granted'?'yes':'no');
   try{localStorage.setItem(consentKey,JSON.stringify(choices));}catch{}
   if(analytics==='denied')ga4={};
   syncAnalytics();
   window.__avTelemetry?.updateConsent?.(choices);
   choice.hidden=true;
  }));
 }
 document.addEventListener('click',ev=>{const a=ev.target.closest('a');if(!a)return;const href=a.getAttribute('href');if(!href)return;if(href.startsWith('tel:'))event('phone_click');else if(href.startsWith('mailto:'))event('email_click');else if(/^https:\/\/www\.google\.com\/maps\/search\//i.test(href))event('directions_click');else if(href.startsWith('/get-a-quote/'))event('quote_click');else if(a.hasAttribute('data-shop')||/^https:\/\/(shop\.|www\.)theautovos\.com(?:\/shop|\/$)/.test(href))event('shop_click');});
 document.querySelectorAll('.av-mobile-menu').forEach(menu=>{menu.addEventListener('keydown',ev=>{if(ev.key==='Escape'){menu.open=false;menu.querySelector('summary').focus();}});});

 document.querySelectorAll('[data-map]').forEach(b=>b.addEventListener('click',()=>{const target=document.getElementById(b.dataset.map),frame=document.createElement('iframe');frame.title='Auto Vos location in Colorado Springs';frame.className='av-location-map';frame.src='https://maps.google.com/maps?q=Auto%20Vos%202130%20Spectra%20Drive%20Colorado%20Springs&output=embed';frame.loading='lazy';frame.referrerPolicy='no-referrer';target.replaceChildren(frame);event('map_open');}));
 document.querySelectorAll('[data-load-video]').forEach(b=>b.addEventListener('click',()=>{const id=b.dataset.loadVideo;if(!/^[a-zA-Z0-9_-]{11}$/.test(id))return;const frame=document.createElement('iframe');frame.title='Auto Vos installation video';frame.src='https://www.youtube-nocookie.com/embed/'+id+'?autoplay=1';frame.allow='accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture';frame.allowFullscreen=true;b.closest('.site-video').replaceChildren(frame);event('video_play',{video_id:id});}));

 const hero=document.querySelector('#site-hero-video'),heroToggle=document.querySelector('[data-hero-toggle]');
 if(hero&&heroToggle){
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');let userPaused=false,userEnabled=false,visible=true;
  const saveData=Boolean(navigator.connection?.saveData);
  const allowed=()=>!userPaused&&(!reduced.matches&&!saveData||userEnabled);
  const label=(retry=false)=>{retry=retry===true;const paused=retry||hero.paused;const name=retry?'Retry background video':paused?'Play background video':'Pause background video';heroToggle.setAttribute('aria-label',name);heroToggle.title=name;heroToggle.querySelector('[data-hero-play]').toggleAttribute('hidden',!paused);heroToggle.querySelector('[data-hero-pause]').toggleAttribute('hidden',paused);};
  function syncHero(){
   if(!allowed()||!visible||document.hidden){hero.pause();if(!allowed())hero.classList.remove('is-playing');label();return;}
   if(!hero.getAttribute('src')){hero.src=matchMedia('(max-width:700px)').matches?hero.dataset.mobileSrc:hero.dataset.desktopSrc;hero.load();}
   hero.muted=true;hero.play().catch(()=>{hero.classList.remove('is-playing');label();});
  }
  heroToggle.hidden=false;
  heroToggle.addEventListener('click',()=>{if(!hero.paused){userPaused=true;userEnabled=false;}else{userPaused=false;userEnabled=true;}syncHero();});
  hero.addEventListener('playing',()=>{if(!allowed()||!visible||document.hidden){hero.pause();return;}hero.classList.add('is-playing');label();});
  hero.addEventListener('pause',label);hero.addEventListener('error',()=>{hero.classList.remove('is-playing');label(true);});
  reduced.addEventListener('change',()=>{userEnabled=false;syncHero();});document.addEventListener('visibilitychange',syncHero);
  if('IntersectionObserver' in window)new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;syncHero();},{threshold:0}).observe(hero.closest('.av-home-hero'));
  syncHero();
 }
 const form=document.querySelector('#inquiry');if(!form)return;
 const simulated=document.body.dataset.inquiryMode!=='live';
 form.querySelectorAll('fieldset').forEach(f=>f.disabled=false);const send=document.querySelector('#send');send.disabled=false;
 const query=new URLSearchParams(location.search);const make=query.get('make');if(make&&['Porsche','BMW','Tesla','Porsche 911 Targa'].includes(make))form.elements.vehicle.value=make;const prefill=query.get('service')==='choose'?'general':query.get('service');if(serviceIds.includes(prefill))form.elements.service.value=prefill;
 function replyRequirement(){for(const id of ['email','phone']){const required=form.elements.reply.value===id;form.elements[id].required=required;form.querySelector('label[for="'+id+'"]').textContent=(id==='email'?'Email':'Phone')+(required?' (required)':' (optional)');}}replyRequirement();form.elements.reply.addEventListener('change',replyRequirement);
 let started=false,pending=false,finished=false,txId='',txSig='';form.addEventListener('input',()=>{if(!started){started=true;event('form_start');}});
 const summary=document.querySelector('#errors'),status=document.querySelector('#form-status');
 function errors(values){summary.replaceChildren();for(const el of form.querySelectorAll('[aria-invalid]'))el.removeAttribute('aria-invalid');for(const el of form.querySelectorAll('.av-field-error'))el.hidden=true;summary.hidden=!Object.keys(values).length;if(summary.hidden)return;const h=document.createElement('h2');h.textContent='Please check these details';const list=document.createElement('ul');for(const [id,message] of Object.entries(values)){const field=form.elements[id];if(!field)continue;field.setAttribute('aria-invalid','true');const hint=document.getElementById(id+'-error');if(hint){hint.textContent=message;hint.hidden=false;field.setAttribute('aria-describedby',id+'-error');}const li=document.createElement('li'),a=document.createElement('a');a.href='#'+id;a.textContent=message;a.addEventListener('click',ev=>{ev.preventDefault();field.focus();});li.append(a);list.append(li);}summary.append(h,list);summary.focus();}
 form.addEventListener('submit',async ev=>{ev.preventDefault();if(pending||finished)return;const data=Object.fromEntries(new FormData(form));data.consent=form.elements.consent.checked;data.followup_permission=Boolean(form.elements.followup_consent?.checked);delete data.followup_consent;data.context=source;if(analyticsAllowed&&gaClientId)data.ga_client_id=gaClientId;if(analyticsAllowed&&gaSessionId)data.ga_session_id=gaSessionId;data.token=simulated?'local-demo':data['cf-turnstile-response']||'';delete data['cf-turnstile-response'];const draftId=window.__avDrafts?.getActiveDraftId?.();if(draftId)data.draft_id=draftId;const invalid={};if(!data.name.trim())invalid.name='Enter your name.';if(!serviceIds.includes(data.service))invalid.service='Choose a service.';if(!data.vehicle.trim())invalid.vehicle='Enter your vehicle year, make and model.';if(data.reply==='email'&&(!data.email||!form.elements.email.validity.valid))invalid.email='Enter a valid email address.';if(data.reply==='phone'&&(!/^[+\d() .-]{7,40}$/.test(data.phone)||data.phone.replace(/\D/g,'').length<7))invalid.phone='Enter a valid phone number.';if(!data.consent)invalid.consent='Please allow us to reply to this inquiry.';errors(invalid);if(Object.keys(invalid).length)return;if(!simulated&&!data.token){status.hidden=false;status.textContent='Please complete the spam check before sending. If it does not load, call or email us.';status.focus();return;}const sig=JSON.stringify([data.service,data.vehicle,data.timing,data.message,data.name,data.reply,data.email,data.phone,data.followup_permission]);if(!txId||sig!==txSig){txSig=sig;txId=typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():'tx-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);}data.transaction_id=txId;pending=true;send.disabled=true;send.textContent='Sending…';status.hidden=false;status.textContent=simulated?'Trying the demo…':'Submitting your inquiry…';
 try{const response=await fetch('/api/inquiry',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(23000)});const result=await response.json();if(result.errors){errors(result.errors);status.hidden=true;}else{status.textContent=result.message+(result.id?' Reference: '+result.id:'');status.focus();if(result.state==='accepted'||result.state==='simulated'){finished=true;send.textContent=simulated?'Demo complete':'Inquiry accepted';if(result.state==='accepted')window.__avDrafts?.markSubmitted?.();if(response.ok&&result.state==='accepted'){if(!result.ga4_lead_queued)event('generate_lead',{service:data.service});window.__avTelemetry?.onLeadAccepted?.(result.lead_event_id,data.service);}}else if(result.state==='uncertain'){finished=true;send.textContent='Contact the studio to confirm';}}}catch{status.textContent='We could not confirm delivery. It may have gone through. Please call or email the studio before sending again. Your details are still here.';status.focus();finished=true;send.textContent='Contact the studio to confirm';}finally{pending=false;if(!finished){send.disabled=false;send.textContent=simulated?'Try demo inquiry':'Request a quote';if(!simulated)window.turnstile?.reset();}}});
})();
