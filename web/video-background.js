(() => {
 const routinePosition = link => {
   const player = link.closest('.rp-routine-player-row');
   if (!player || !link.closest('.rp-routine-pager')) return;
   return {
     scrollY: window.scrollY,
     playerTop: player.getBoundingClientRect().top,
     direction: link.classList.contains('rp-routine-pager-next') ? 'next' : 'previous'
   };
 };
 if(window.parent!==window && window.name==='rp-content-frame'){
   document.documentElement.classList.add('rp-embedded-page');
   document.body.classList.add('rp-video-wide','rp-video-pages');
   document.querySelectorAll('.rp-hero-background').forEach(v=>{v.pause();v.removeAttribute('src');v.remove();});
   document.addEventListener('click',event=>{const a=event.target.closest?.('a[href]');if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||!a||a.target==='_blank'||a.matches('[download],[data-routine-download],[data-direct-download]'))return;const u=new URL(a.href,location.href);if(/^https?:$/.test(u.protocol)&&u.origin!==location.origin){event.preventDefault();window.top.location.assign(u.href);}else if(u.origin===location.origin&&u.pathname!==location.pathname&&!a.hasAttribute('data-direct-download')){event.preventDefault();event.stopImmediatePropagation();window.parent.RPBackgroundNavigate(u.href,routinePosition(a));}},true);
   const updateBlur=()=>{if(!window.frameElement?.classList.contains('rp-frame-pending'))window.parent.RPBackgroundScroll?.(window.scrollY);};
   window.addEventListener('scroll',updateBlur,{passive:true});
   window.addEventListener('pageshow',updateBlur);
   updateBlur();
   return;
 }
 let video=document.querySelector('.rp-hero-background');
 if(!video){video=document.createElement('video');video.className='rp-hero-background';video.muted=true;video.loop=true;video.autoplay=true;video.playsInline=true;video.preload='none';video.poster='/assets/videos/poster-1.jpg';video.dataset.backgroundSrc='/assets/videos/hero-background.mp4';video.setAttribute('playsinline','');video.setAttribute('aria-hidden','true');video.tabIndex=-1;}
 const layer=document.querySelector('body>.rp-wide-background')||document.createElement('div');layer.className='rp-wide-background';layer.setAttribute('aria-hidden','true');
 document.body.classList.add('rp-video-wide','rp-video-pages');document.body.prepend(layer);layer.append(video);
 let blurFrame;
 window.RPBackgroundScroll=position=>{
   cancelAnimationFrame(blurFrame);
   blurFrame=requestAnimationFrame(()=>{
     const blur=Math.min(12,Math.max(0,position)/45);
     video.style.filter='blur('+blur.toFixed(2)+'px)';
   });
 };
 const updateBlur=()=>{if(!document.body.classList.contains('rp-navigation-shell'))window.RPBackgroundScroll(window.scrollY);};
 window.addEventListener('scroll',updateBlur,{passive:true});
 window.addEventListener('pageshow',updateBlur);
 const resize=updateBlur;
 updateBlur();
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const connection=navigator.connection;
 let visible=true,ready=false;
 const sync=()=>{if(!ready||reduced.matches||connection?.saveData||['slow-2g','2g'].includes(connection?.effectiveType)||document.hidden||!visible){video.pause();return;}video.muted=true;if(!video.getAttribute('src'))video.src=video.dataset.backgroundSrc;video.play().catch(()=>{});};
 document.addEventListener('visibilitychange',sync);reduced.addEventListener('change',sync);connection?.addEventListener('change',sync);
 if('IntersectionObserver'in window){const observer=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;sync();});observer.observe(layer);}
 const allowPlayback = () => {
   const start = () => { ready = true; sync(); };
   if ('requestIdleCallback' in window) requestIdleCallback(start, {timeout: 1000});
   else setTimeout(start, 0);
 };
 if (document.readyState === 'complete') allowPlayback();
 else window.addEventListener('load', allowPlayback, {once: true});
 // Keep the video document alive while each page retains its own scripts and account flow.
 const initialURL=location.href,initialTitle=document.title;let frame=null,pending=null,initialScroll=0;
 const allowed=url=>url.origin===location.origin && /^\/(?:price|routines(?:\/[a-z0-9-]+)?|free(?:\/[a-z0-9-]+)?|about|account|legal\/(?:seller|privacy|terms|refunds|delivery))?\/?$/.test(url.pathname);
 function showFrame(url,fromHistory=false,position){
   pending?.remove();
   if(!frame)initialScroll=scrollY;
   const next=document.createElement('iframe');
   pending=next;next.name='rp-content-frame';next.className='rp-content-frame rp-frame-pending';
   next.title='Routine Pack';next.setAttribute('allow','autoplay; fullscreen');
   next.setAttribute('aria-hidden','true');next.inert=true;
   next.addEventListener('load',async()=>{
     if(pending!==next)return;
     let href,title;
     try{
       const child=next.contentWindow;
       if(child.location.href==='about:blank')return;
       await child.RP_I18N?.ready;
       child.RP_I18N?.apply?.();
       href=child.location.href;title=child.document.title;
     }catch{
       if(pending===next){next.remove();pending=null;}
       return;
     }
     if(pending!==next)return;
     document.querySelectorAll('dialog[open]').forEach(d=>d.close());
     document.querySelectorAll('video:not(.rp-hero-background)').forEach(media=>media.pause());
     const previous=frame;
     frame=next;pending=null;
     document.body.classList.add('rp-navigation-shell');
     window.scrollTo(0,0);
     next.classList.remove('rp-frame-pending');next.removeAttribute('aria-hidden');next.inert=false;
     const child = next.contentWindow;
     const childDocument = next.contentDocument;
     if (position) {
       const player = childDocument.querySelector('.rp-routine-player-row');
       const top = player
         ? child.scrollY + player.getBoundingClientRect().top - position.playerTop
         : position.scrollY;
       child.scrollTo({top, behavior: 'instant'});
     }
     previous?.remove();
     if(!fromHistory&&href!==location.href)history.pushState({rpPage:true},'',href);
     document.title=title||initialTitle;
     if (!fromHistory) {
       const link = position && childDocument.querySelector('.rp-routine-pager-' + position.direction);
       (link || childDocument.querySelector('main'))?.focus({preventScroll:true});
     }
     window.RPBackgroundScroll(next.contentWindow.scrollY);
     sync();
   });
   next.src=url;
   document.body.append(next);
 }
 window.RPBackgroundNavigate=(url,position)=>{const u=new URL(url,location.href);if(u.origin===location.origin)showFrame(u.href,false,position);};
 document.addEventListener('click',event=>{
   if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
   const a=event.target.closest?.('a[href]');if(!a||a.target||a.matches('[download],[data-routine-download],[data-direct-download]'))return;
   const url=new URL(a.href,location.href);if(!allowed(url)||url.href===location.href||(url.pathname===location.pathname&&url.hash))return;
   event.preventDefault();event.stopImmediatePropagation();showFrame(url.href,false,routinePosition(a));
 },true);
 window.addEventListener('popstate',()=>{
   if(!frame&&!pending)return;
   if(location.href===initialURL){
     pending?.remove();pending=null;
     frame?.remove();frame=null;
     document.body.classList.remove('rp-navigation-shell');document.title=initialTitle;
     window.scrollTo(0,initialScroll);resize();sync();
   }else showFrame(location.href,true);
 });
})();
