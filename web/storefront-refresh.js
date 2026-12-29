(() => {
  'use strict';
  // Paint a display-only account summary before account and subscription requests.
  document.body.classList.add('rp-premium');
  const headerKey='rp_account_header_v1';
  const sessionTag=token=>{
    let hash=2166136261;
    for(const character of token)hash=Math.imul(hash^character.charCodeAt(0),16777619);
    return hash>>>0;
  };
  const clearHeader=()=>{try{sessionStorage.removeItem(headerKey);}catch{}};
  window.RPAccountHeader={
    save(token,name,level){
      if(!token||!['Free','Pro','Ultra','Admin'].includes(level))return;
      try{sessionStorage.setItem(headerKey,JSON.stringify({tag:sessionTag(token),name:String(name||'Account').slice(0,80),level}));}catch{}
    },
    clear:clearHeader
  };
  let headerToken=null,headerSnapshot=null;
  try{
    headerToken=localStorage.getItem('mukvik_store_session');
    if(headerToken){
      const snapshot=JSON.parse(sessionStorage.getItem(headerKey)||'null');
      if(snapshot?.tag===sessionTag(headerToken)&&typeof snapshot.name==='string'&&['Free','Pro','Ultra','Admin'].includes(snapshot.level))headerSnapshot=snapshot;
    }else clearHeader();
  }catch{}
  for(const box of document.querySelectorAll('[data-store-auth]')){
    if(headerToken){
      const summary=document.createElement('span');summary.className='rp-account-pending';
      const name=document.createElement('span');name.className='rp-member-name';name.textContent=headerSnapshot?.name||'Account';
      summary.append(name);
      if(headerSnapshot){
        const badge=document.createElement('span');badge.className='rp-member-tier';badge.textContent=headerSnapshot.level;summary.append(badge);
      }
      box.replaceChildren(summary);
      box.setAttribute('aria-busy','true');
    }
    box.dataset.rpAuthReady='';
  }

  if(!document.querySelector('link[href^="/storefront-design.css"]')){
    const design=document.createElement('link');
    design.rel='stylesheet';design.href='/storefront-design.css?v=8';
    document.head.append(design);
  }
  document.querySelectorAll('.rp-wordmark,.rp-footer-brand').forEach(mark=>mark.remove());
  for(const logo of document.querySelectorAll('.site-header .logo-wrap,footer>a:has(img)')){
    const image=document.createElement('img');
    image.src='/assets/dj-tools-logo.webp';image.alt='DJ Tools';
    image.width=600;image.height=240;image.className='rp-dj-brand';
    logo.replaceChildren(image);
  }
  const mainContent = document.querySelector('main');
  if (mainContent) {
    mainContent.id ||= 'main-content';
    mainContent.tabIndex = -1;
    const skip = document.createElement('a');
    skip.className = 'rp-skip-link';
    skip.href = '#' + mainContent.id;
    skip.dataset.i18n = 'Skip to content';
    skip.textContent = 'Skip to content';
    skip.addEventListener('click', () => mainContent.focus({ preventScroll: true }));
    document.body.prepend(skip);
  }

  function plan(home, detail = false) {
    const heading = home || detail ? 'h2' : 'h1';
    const offer = (tier, name, price, futurePrice, description) =>
      '<div class="rp-plan-offer rp-offer-' + tier + '" hidden data-plan-tier="' + tier + '"><p class="rp-plan-name">' + name + '</p><span class="rp-plan-edition">' + (tier==='pro'?'FULL LIBRARY':'ESSENTIALS') + '</span>' +
      '<p class="rp-plan-price"><del class="rp-plan-future-price" title="Planned 2027 price">$' + futurePrice + '</del> $' + price + ' <small>/ month</small></p><p class="rp-plan-rate-note">Same price on renewal.</p><p>' + description + '</p>' +
      '<ul class="rp-plan-features"><li>' + (tier === 'pro' ? 'All ' + (tierCounts.free + tierCounts.standard + tierCounts.pro) + ' routines' : tierCounts.standard + ' Pro routines') +
      '</li><li>Video previews</li><li>Downloads with an active subscription</li></ul>' +
      '<div class="rp-plan-pending" role="status">Checking availability…</div></div>';
    const free = '<div class="rp-plan-offer rp-offer-free" hidden><p class="rp-plan-name">Free</p><span class="rp-plan-edition">FREE ROUTINES</span>' +
      '<p class="rp-plan-price">$0</p><p>Get started with the free routines.</p>' +
      '<ul class="rp-plan-features"><li>' + tierCounts.free + ' free routines</li><li>Video previews</li><li>Downloads with a free account</li></ul>' +
      '<a class="store-button" href="/routines/#free-routines">Browse free routines</a></div>';
    return '<section class="rp-plan rp-plan-tiers' + (home ? ' rp-plan-home' : '') + '" id="standard-plan" aria-labelledby="rp-plan-title">' +
      '<div class="rp-plan-copy"><p class="rp-plan-kicker">THE ROUTINE LIBRARY</p><' + heading + ' id="rp-plan-title" data-i18n="Choose your plan.">Choose your plan.</' + heading + '>' +
      '<p>Preview the routines and choose the downloads you want.</p></div>' +
      offer('standard','Pro',15,25,'The essentials for your next set.') +
      offer('pro','Ultra',30,45,'The full library, including Ultra exclusives.') + free + '</section>';
  }
  const nav = document.querySelector('.site-header nav');
  if (nav) {
    const price = document.createElement('a');
    price.className = 'rp-price-link';
    price.href = '/price/';
    if (/^\/price\/?$/.test(location.pathname)){price.classList.add('active');price.setAttribute('aria-current','page');}
    price.textContent = 'Price';
    nav.querySelectorAll('a[href="/packs/"],a[href="/free/"]').forEach(node=>node.remove());
    const routines=nav.querySelector('a[href="/routines/"]');
    if(routines)routines.after(price);else nav.append(price);
    nav.classList.add('rp-main-menu');
    const header=nav.closest('.site-header');
    const menu=header.querySelector('[data-menu]');
    const accountActions=header.querySelector('.store-header-actions');
    const compact=matchMedia('(max-width:760px)');
    const placeAccount=()=>{
      if(!accountActions)return;
      if(compact.matches)nav.append(accountActions);
      else header.append(accountActions);
    };
    placeAccount();compact.addEventListener('change',placeAccount);

    const normalize=path=>path.replace(/\/$/,'')||'/';
    for(const link of nav.querySelectorAll('a[href]')){
      const path=normalize(new URL(link.href).pathname);
      const here=normalize(location.pathname);
      const active=here===path||(path!=='/'&&here.startsWith(path+'/'));
      link.classList.toggle('active',active);
      if(active)link.setAttribute('aria-current',here===path?'page':'true');
      else link.removeAttribute('aria-current');
    }
    if(menu){
      nav.id=nav.id||'rp-main-navigation';
      menu.setAttribute('aria-controls',nav.id);
      const sync=()=>menu.setAttribute('aria-expanded',String(header.classList.contains('menu-open')||nav.classList.contains('open')));
      const close=()=>{header.classList.remove('menu-open');nav.classList.remove('open');sync();};
      const observer=new MutationObserver(sync);
      for(const node of [header,nav])observer.observe(node,{attributes:true,attributeFilter:['class']});
      sync();
      nav.addEventListener('click',event=>{if(event.target.closest('a'))close();});
      document.addEventListener('click',event=>{if(!header.contains(event.target))close();});
      document.addEventListener('keydown',event=>{
        if(event.key==='Escape'&&menu.getAttribute('aria-expanded')==='true'){close();menu.focus();}
      });
    }
  }

  document.querySelectorAll('main a[href="/free/"]').forEach(node => node.href='/routines/#free-routines');
  document.querySelectorAll('main a[href="/packs/"]').forEach(node => {
    if (node.matches('.route-card')) node.remove();
    else node.href = '/routines/';
  });
  document.querySelectorAll('a[href^="/packs/routine-"]').forEach(node => {
    const slug = /^\/packs\/(routine-0[1-6])\/?$/.exec(node.getAttribute('href'))?.[1];
    if (slug) node.href = '/routines/' + ({'routine-01':'whos-that-girl-drop-it-like-its-hot','routine-02':'pyhu-shik-shak-shok','routine-03':'temperature-maad-city','routine-04':'shut-up-shut-up-and-let-me-go','routine-05':'axel-f-promiscuous','routine-06':'empire-state-of-mind'})[slug] + '/';
  });

  for(const links of document.querySelectorAll('footer .legal-links')){
    if(location.pathname!=='/'){links.remove();continue;}
    const group=document.createElement('details');group.className='rp-legal-group';
    const label=document.createElement('summary');label.textContent='Legal';label.dataset.i18n='Legal';
    links.before(group);group.append(label,links);
  }
  const socialIcons={
    instagram:'<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.5" cy="6.5" r="1.2"/>',
    youtube:'<path d="M23 7a3 3 0 0 0-2-2c-2-.5-7-.5-9-.5S5 4.5 3 5a3 3 0 0 0-2 2 27 27 0 0 0 0 10 3 3 0 0 0 2 2c2 .5 7 .5 9 .5s7 0 9-.5a3 3 0 0 0 2-2 27 27 0 0 0 0-10Z"/><path d="m10 8 6 4-6 4Z" fill="#0d1018"/>',
    tiktok:'<path d="M16.6 1h-3.7v14.7a3.1 3.1 0 1 1-2.7-3.1V8.9a6.8 6.8 0 1 0 6.4 6.8V8.2a9.2 9.2 0 0 0 5.4 1.7V6.2A5.5 5.5 0 0 1 16.6 1Z"/>'
  };
  for(const link of document.querySelectorAll('footer .social-links a')){
    const name=Object.keys(socialIcons).find(name=>link.href.includes(name));
    if(!name)continue;
    const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
    icon.classList.add('rp-social-icon');icon.setAttribute('viewBox','0 0 24 24');
    icon.setAttribute('aria-hidden','true');icon.setAttribute('focusable','false');
    icon.innerHTML=socialIcons[name];link.prepend(icon);
  }
  const hero = document.querySelector('.rp-home .rp-hero');
  if (hero) {
    const actions = hero.querySelector('.rp-actions');
    const copy=hero.querySelector('.rp-hero-copy');
    const headline=copy.querySelector('h1');
    delete headline.dataset.i18n;
    headline.innerHTML='<span data-i18n="Watch!">WATCH!</span><br><span data-i18n="Practice!">PRACTICE!</span><br><span data-i18n="Perform!">PERFORM!</span>';
    copy.querySelector('.rp-editorial-kicker')?.remove();
    const lead=copy.querySelector('.rp-lead')||document.createElement('p');lead.className='rp-lead';
    lead.textContent='Learn creative DJ routines with video lessons and downloadable audio.';
    lead.dataset.i18n=lead.textContent;actions.before(lead);
    const skills=document.createElement('ul');skills.className='rp-skills';
    skills.innerHTML=['Tone Play','Wordplay','DJ Tricks','Creative Transitions'].map(skill=>'<li data-i18n="'+skill+'">'+skill+'</li>').join('');
    actions.after(skills);

    document.querySelector('#lessons')?.remove();
    const preview=document.querySelector('.home-video-section');
    if(preview){
      preview.id='watch-routines';
      const performances=document.createElement('section');
      performances.className='rp-more-performances rp-performance-gallery';
      performances.innerHTML='<h3 data-i18n="More performances">More performances</h3>';
      preview.before(performances);
      const gallery=document.createElement('div');gallery.className='rp-performance-tiles';
      const modal=document.createElement('dialog');modal.className='rp-performance-modal';
      const close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','Close video');
      const player=document.createElement('video');player.controls=true;player.playsInline=true;
      modal.append(close,player);document.body.append(modal);
      close.addEventListener('click',()=>modal.close());
      modal.addEventListener('close',()=>{player.pause();player.removeAttribute('src');player.load();});
      preview.querySelectorAll('[data-video]').forEach(choice=>{
        const tile=document.createElement('button');tile.type='button';
        tile.setAttribute('aria-label','Play performance '+choice.dataset.video);
        tile.append(choice.querySelector('img').cloneNode(true));
        tile.addEventListener('click',()=>{
          player.poster=choice.dataset.videoPoster||'/assets/videos/poster-'+choice.dataset.video+'.jpg';
          player.src=choice.dataset.videoSrc||'/assets/videos/video-'+choice.dataset.video+'.mp4';
          modal.showModal();player.play().catch(()=>{});
        });
        gallery.append(tile);
      });
      performances.append(gallery);preview.remove();
      const featuredMedia='/assets/free-videos/work-it-x-candy-shop';
      hero.classList.add('rp-hero-featured');
      hero.insertAdjacentHTML('beforeend', `<section class="rp-featured-routine" aria-labelledby="rp-featured-title">
        <div class="rp-featured-copy">
          <h2 id="rp-featured-title">Work It × Candy Shop</h2>
          <a href="/free/work-it-x-candy-shop/" data-i18n="Open free routine">Open free routine</a>
        </div>
        <video controls playsinline preload="none" poster="${featuredMedia}.jpg" src="${featuredMedia}.mp4" aria-labelledby="rp-featured-title"></video>
      </section>`);
    }
    if(actions) actions.innerHTML='<a class="rp-get-started" href="/routines/">Get Started</a>';
    const brands = [
      ['rekordbox', 'rekordbox.svg'], ['Serato', 'serato.svg'],
      ['VirtualDJ', 'virtualdj-white.svg'], ['TRAKTOR', 'traktor.svg'],
      ['djay by Algoriddim', 'djay-official.png']
    ];
    const logos = () => brands.map(([name, file]) => '<img src="/assets/software/' + file + '" alt="' + name + '" loading="eager" decoding="async">').join('');
    const softwareAnchor=hero.querySelector('.rp-featured-routine')||hero.querySelector('.rp-hero-copy');
    softwareAnchor?.insertAdjacentHTML('afterend', '<section class="rp-software" aria-label="DJ software: rekordbox, Serato, VirtualDJ, Traktor and djay by Algoriddim"><div class="rp-ticker"><div class="rp-logo-group">' + logos() + '</div></div></section>');
    document.querySelector('main.rp-home')?.insertAdjacentHTML('beforeend', '<section class="rp-author"><img src="/assets/mukvik-live.jpg" width="1280" height="851" alt="Mukvik performing a DJ set in a club" loading="lazy" decoding="async"><div><p>BEHIND THE ROUTINES</p><p>I’m Mukvik, an open-format DJ and producer from Kyiv. I build routines around wordplay, tone play and transitions across hip-hop, R&amp;B, pop and club music.</p><a href="/about/">More about Mukvik →</a></div></section>');
  }

  const packRoutines = [
    ['Who’s That Girl × Drop It Like It’s Hot','routine-01','whos-that-girl-drop-it-like-its-hot'],
    ['PYHU × Shik Shak Shok','routine-02','pyhu-shik-shak-shok'],
    ['Temperature × M.A.A.D City','routine-03','temperature-maad-city'],
    ['Shut Up × Shut Up and Let Me Go','routine-04','shut-up-shut-up-and-let-me-go'],
    ['Axel F × Promiscuous','routine-05','axel-f-promiscuous'],
    ['Empire State of Mind','routine-06','empire-state-of-mind']
  ];
  // The Railway build inserts only public catalogue fields here.
  const routineMedia = /* routine-media:start */[]/* routine-media:end */;
  const newRoutines = routineMedia.filter(routine => routine.title);
  const mediaSlugs = new Set(routineMedia.map(routine => routine.slug));
  const coverPath = slug => '/assets/routine-covers/' + slug + '.jpg';
  const previewPath = slug => '/assets/routine-previews-v3/' + slug;
  const freePackSlugs = new Set(['routine-04','routine-06',
    ...newRoutines.filter(routine => routine.tier === 'free').map(routine => routine.slug)]);
  const ultraRoutines = new Set(['routine-03','routine-05','call-me-maybe-poker-face', ...newRoutines.filter(routine => routine.tier === 'pro').map(routine => routine.slug)]);
  const tierFor = id => freePackSlugs.has(id)?'free':ultraRoutines.has(id)?'pro':'standard';
  const badgeFor = tier => '<span class="rp-routine-tier rp-routine-tier-'+tier+'">'+({free:'Free',standard:'Pro',pro:'Ultra'})[tier]+'</span>';
  const promotedRoutine=['Get Right × Just a Lil Bit','get-right-x-just-a-lil-bit'];
  const otherRoutines = [
    promotedRoutine,
    ['Call Me Maybe × Poker Face','call-me-maybe-poker-face'],
    ['Tell Me Why × Trust Me','tell-me-why-trust-me'],
    ['Calm Down × Crazy in Love','calm-down-crazy-in-love'],
    ['Yeah × La Vida Es Un Carnaval','yeah-la-vida-es-un-carnaval'],
    ['Not Like Us × Candy Shop','not-like-us-candy-shop'],
    ['Macarena × Candy Shop','macarena-candy-shop'],
    ['Levitation to Can’t Stop × Rompe','levitation-cant-stop-rompe'],
    ['I Know You Want Me × Chandelier','i-know-you-want-me-chandelier'],
    ...newRoutines.map(({title,slug}) => [title,slug])
  ];
  const freeRoutines = [
    ['Work It × Candy Shop','work-it-x-candy-shop'],
    ['Rihanna Routine','rihanna-routine'],
    ['Macarena × Gasolina','macarena-gasolina'],
    ['Slick × Love Me Again','slick-love-me-again'],
    ['One More Time','one-more-time']
  ];
  const tierCounts = {free: freeRoutines.length, standard: 0, pro: 0};
  for (const id of [...packRoutines.map(([,id]) => id), ...otherRoutines.map(([,slug]) => slug)]) {
    tierCounts[tierFor(id)]++;
  }
  const paidPath = slug => '/routines/' + slug + '/';
  const freePath = slug => '/free/' + slug + '/';
  const pages = new Map([
    ...packRoutines.map(([title,id,slug])=>[slug,[title,paidPath(slug),tierFor(id)]]),
    ...otherRoutines.map(([title,slug])=>[slug,[title,paidPath(slug),tierFor(slug)]]),
    ...freeRoutines.map(([title,slug])=>[slug,[title,freePath(slug),'free']])
  ]);
  const mixedOrder = [
    ...newRoutines.map(({slug}) => slug).reverse(),
    'work-it-x-candy-shop','get-right-x-just-a-lil-bit',
    'temperature-maad-city','pyhu-shik-shak-shok',
    'whos-that-girl-drop-it-like-its-hot','shut-up-shut-up-and-let-me-go',
    'tell-me-why-trust-me','axel-f-promiscuous',
    'calm-down-crazy-in-love','rihanna-routine',
    'not-like-us-candy-shop','macarena-gasolina',
    'call-me-maybe-poker-face','empire-state-of-mind',
    'macarena-candy-shop','slick-love-me-again',
    'yeah-la-vida-es-un-carnaval','levitation-cant-stop-rompe',
    'one-more-time','i-know-you-want-me-chandelier'
  ];
  const routinePages = mixedOrder.map(slug=>pages.get(slug));
  function addFreeRoutines(grid) {
    for (const [index,[title,slug]] of freeRoutines.entries()) {
      const card=document.createElement('article');
      card.className='standalone-routine available-routine rp-tiered-routine';
      if(index===0)card.id='free-routines';
      card.innerHTML='<span class="rp-routine-tier rp-routine-tier-free">Free</span><div class="individual-card-layout"><img class="individual-performance-video" loading="lazy" decoding="async" alt=""><div><h2></h2><a class="routine-detail-link">Open Routine</a></div></div>';
      card.querySelector('img').src='/assets/free-videos/'+slug+'.jpg';
      card.querySelector('h2').textContent=title;
      card.querySelector('a').href=freePath(slug);
      grid.append(card);
    }
    const cards=new Map(Array.from(grid.children, card=>[card.querySelector('a.routine-detail-link')?.pathname.replace(/\/?$/,'/'),card]));
    const ordered=document.createDocumentFragment();
    for(const [,href] of routinePages){
      const card=cards.get(href);
      if(card)ordered.append(card);
    }
    grid.prepend(ordered);
  }
  const catalogueKey = 'rp_catalogue_view_v1';
  function readCatalogueView() {
    try {
      return JSON.parse(sessionStorage.getItem(catalogueKey)) || {};
    } catch {
      return {};
    }
  }

  function addRoutinePager(section) {
    const {tier} = readCatalogueView();
    const tierOrder = ['free', 'standard', 'pro'];
    // Keep the grouped sequence after crossing into another tier.
    const sequence = tierOrder.includes(tier)
      ? tierOrder.flatMap(group => routinePages.filter(([, , pageTier]) => pageTier === group))
      : routinePages;
    const path=location.pathname.replace(/\/?$/,'/');
    const position=sequence.findIndex(([,href])=>href===path);
    if(position<0)return;
    const pager=document.createElement('nav');pager.className='rp-routine-pager';pager.setAttribute('aria-label','Browse routines');
    for(const [offset,side] of [[-1,'previous'],[1,'next']]){
      const [title,href]=sequence[(position+offset+sequence.length)%sequence.length];
      const link=document.createElement('a');link.className='rp-routine-pager-'+side;link.href=href;
      link.setAttribute('aria-label',(offset<0?'Previous routine: ':'Next routine: ')+title);
      const direction=document.createElement('span');direction.className='rp-pager-direction';direction.textContent=offset<0?'← Previous':'Next →';
      const label=document.createElement('strong');label.textContent=title;
      const arrow = document.createElement('span');
      arrow.className = 'rp-pager-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = offset < 0 ? '←' : '→';
      link.append(direction,label,arrow);pager.append(link);
    }
    const video = section.querySelector('video');
    if (!video) {
      section.after(pager);
      return;
    }
    const row = document.createElement('div');
    row.className = 'rp-routine-player-row';
    video.before(row);
    row.append(video, pager);
  }
  function addRoutineActions(section,slug,freeSlug=false) {
    const player=section.querySelector('video');
    const actions=document.createElement('div');actions.className='rp-detail-controls';actions.dataset.routineActions='';
    if(player){
      actions.classList.add('rp-detail-controls-pair');
      const play=document.createElement('button');play.type='button';play.className='store-button';play.textContent='Play';play.dataset.i18n='Play';
      play.addEventListener('click',()=>player.paused?player.play().catch(()=>{}):player.pause());
      player.addEventListener('play',()=>{play.dataset.i18n='Pause';play.textContent=window.RP_I18N?.t('Pause')||'Pause';});
      for(const event of ['pause','ended'])player.addEventListener(event,()=>{play.dataset.i18n='Play';play.textContent=window.RP_I18N?.t('Play')||'Play';});
      actions.append(play);
    }
    const download=document.createElement('button');
    download.type='button';
    download.className='store-button primary';
    download.dataset.routineDownload=slug;
    if(freeSlug)download.dataset.freeRoutineDownload='';
    download.textContent='Download';download.dataset.i18n='Download';
    const status=document.createElement('span');status.dataset.routineDownloadStatus='';status.setAttribute('role','status');
    actions.append(download,status);
    section.append(actions);
  }
  function addPracticeGuide(section) {
    const steps = [
      ['💻', 'Download the tracks', 'On your computer, click Download on this routine and unpack the ZIP file.'],
      ['🎛️', 'Load the tracks into your DJ software', 'Open Serato, rekordbox or your usual DJ software. Import the tracks and load them onto your decks.'],
      ['📱', 'Watch on your phone or tablet', 'Sign in to the same Routine Pack account and open this routine’s lesson. The vertical 9:16 video is designed for phone viewing.'],
      ['🎧', 'Follow along on your gear', 'Keep the lesson beside your controller or decks. Pause after each step and repeat it on your own equipment.']
    ];

    const guide = document.createElement('section');
    guide.className = 'rp-practice-guide';
    guide.setAttribute('aria-labelledby', 'practice-guide-title');

    const heading = document.createElement('h2');
    heading.id = 'practice-guide-title';
    heading.textContent = heading.dataset.i18n = 'How to practice this routine';

    const list = document.createElement('ol');
    for (const [icon, title, description] of steps) {
      const item = document.createElement('li');
      const marker = document.createElement('span');
      marker.className = 'rp-practice-icon';
      marker.textContent = icon;
      marker.setAttribute('aria-hidden', 'true');

      const stepTitle = document.createElement('h3');
      stepTitle.textContent = stepTitle.dataset.i18n = title;
      const text = document.createElement('p');
      text.textContent = text.dataset.i18n = description;

      item.append(marker, stepTitle, text);
      list.append(item);
    }
    guide.append(heading, list);
    section.append(guide);
  }

  function normalizeRoutineDetail(section,tier) {
    const heading=section.querySelector('h1');
    if(!heading)return;
    const video=section.querySelector('video');
    const crumb=document.createElement('p');
    crumb.className='rp-catalogue-back';
    crumb.innerHTML='<a href="/routines/">Routines</a>';
    section.className='routine-detail-panel rp-unified-detail';
    section.closest('main')?.classList.add('routine-detail-main');
    if(video){
      video.className='routine-detail-video';
      video.setAttribute('controlslist','nodownload');
      section.replaceChildren(crumb,heading,video);
    }else section.replaceChildren(crumb,heading);
    section.dataset.detailTier=tier;
    crumb.insertAdjacentHTML('afterend',badgeFor(tier));
  }
  const freeDetail=document.querySelector('main .free-intro');
  const freeSlug=/^\/free\/([a-z0-9-]+)(?:\/index\.html|\/)?$/.exec(location.pathname)?.[1];
  if(freeDetail&&freeSlug){
    normalizeRoutineDetail(freeDetail,'free');
    document.getElementById('follow-wall')?.remove();
    addRoutineActions(freeDetail,freeSlug,true);
    addRoutinePager(freeDetail);
    addPracticeGuide(freeDetail);
  }

  function addPackRoutines(grid) {
    const fragment = document.createDocumentFragment();
    for (const [title,slug,path] of packRoutines) {
      const card = document.createElement('article');
      card.id = slug;
      card.className = 'standalone-routine available-routine';
      card.dataset.standardPackCard = slug;
      const isFree=freePackSlugs.has(slug);
      card.classList.add('rp-tiered-routine');
      const image=isFree?'/assets/free-videos/'+path+'.jpg':coverPath(path);
      card.innerHTML = badgeFor(tierFor(slug))+'<div class="individual-card-layout"><img class="individual-performance-video" loading="lazy" alt="" src="'+image+'"><div><h2></h2><a class="routine-detail-link" href="/routines/' + path + '/">Open Routine</a></div></div>';
      if(!isFree)card.querySelector('img').dataset.fullPosterSlug=slug;
      card.querySelector('h2').textContent = title;
      fragment.append(card);
    }
    grid.prepend(fragment);
  }
  // Home: one rail of routine posters per plan, built from the same lists as the catalogue page.
  const homeMain=document.querySelector('main.rp-home');
  if(homeMain&&!homeMain.querySelector('.st-rails')){
    // The library at a glance. The numbers are the same tierCounts the plan cards print, so a newly
    // imported routine is counted here as soon as it is in the catalogue.
    const rails=document.createElement('section');
    rails.className='st-rails';
    const stat=(tier,label,note)=>'<li><a class="st-stat st-stat-'+tier+'" href="/routines/" data-tier="'+tier+'"><b>'+tierCounts[tier]+'</b><strong'+(label==='FREE'?' data-i18n="FREE"':'')+'>'+label+'</strong><span data-i18n="'+note+'">'+note+'</span></a></li>';
    const total=tierCounts.free+tierCounts.standard+tierCounts.pro;
    rails.innerHTML='<div class="st-library-head"><p class="rp-kicker" data-i18n="THE ROUTINE LIBRARY">THE ROUTINE LIBRARY</p>'+
      '<h2 data-i18n="All '+total+' routines">All '+total+' routines</h2><ul class="st-stats">'+
      stat('free','FREE','Get started with the free routines.')+
      stat('standard','Pro','The essentials for your next set.')+
      stat('pro','Ultra','The full library, including Ultra exclusives.')+'</ul></div>';
    // A tile opens the catalogue already filtered to its plan, through the view the catalogue itself remembers.
    window.addEventListener('click',event=>{
      const tile=event.target.closest?.('.st-stat[data-tier]');
      if(!tile)return;
      try { sessionStorage.setItem(catalogueKey,JSON.stringify({tier:tile.dataset.tier,search:'',scroll:0})); } catch {}
    },true);
    (homeMain.querySelector('.rp-hero')||homeMain.firstElementChild)?.insertAdjacentElement('afterend',rails);
    // The plans follow the library directly; the separate performance reel is not shown on the home page.
    homeMain.querySelector('.rp-promo-wrap')?.remove();
    if(!homeMain.querySelector('.rp-plan'))rails.insertAdjacentHTML('afterend',plan(false));
    // The software logos scroll as one continuous strip: the copies exist only to close the loop.
    const logoGroup=homeMain.querySelector('.rp-software .rp-logo-group');
    if(logoGroup&&logoGroup.parentElement.children.length===1){
      for(let copy=0;copy<3;copy++){
        const clone=logoGroup.cloneNode(true);
        clone.setAttribute('aria-hidden','true');
        clone.querySelectorAll('img').forEach(image=>{image.alt='';});
        logoGroup.parentElement.append(clone);
      }
    }
    // Two neighbouring covers fan out behind the featured routine; they are decoration only.
    const featured=homeMain.querySelector('.rp-featured-routine');
    if(featured&&!featured.querySelector('.st-fan-side')){
      const featuredHref=featured.querySelector('a[href]')?.getAttribute('href');
      freeRoutines.map(([,slug])=>({href:freePath(slug),image:'/assets/free-videos/'+slug+'.jpg'})).filter(routine=>routine.href!==featuredHref).slice(0,2).forEach((routine,index)=>{
        const side=document.createElement('span');
        side.className='st-fan-side '+(index?'st-fan-end':'st-fan-start');
        side.setAttribute('aria-hidden','true');
        const image=document.createElement('img');
        image.alt='';image.decoding='async';image.src=routine.image;
        side.append(image);featured.prepend(side);
      });
    }
  }
  if (/^\/price(?:\/index\.html|\/)?$/.test(location.pathname)) {
    document.querySelector('main')?.insertAdjacentHTML('beforeend',plan(false));
    const path='/price/';
    if(!navigator.sendBeacon?.('/api/v2/traffic',path)){
      fetch('/api/v2/traffic',{method:'POST',body:path,keepalive:true}).catch(()=>{});
    }
  }
  if (/^\/about(?:\/index\.html|\/)?$/.test(location.pathname)) {
    const lead=document.querySelector('.about-hero .lead');
    const grid=document.querySelector('.about-grid');
    if(lead){
      lead.textContent='Routine Pack is Mukvik’s library of DJ routines for practicing wordplay, tone play and transitions.';
      lead.dataset.i18n=lead.textContent;
    }
    if(grid)grid.innerHTML='<article><h2 data-i18n="FREE">Free</h2><p data-i18n="Watch previews and create a free account to download Free routines.">Watch previews and create a free account to download Free routines.</p></article>'+
      '<article><h2>Pro</h2><p data-i18n="Unlock Pro routines with audio downloads and full videos where available.">Unlock Pro routines with audio downloads and full videos where available.</p></article>'+
      '<article><h2>Ultra</h2><p data-i18n="Get the full library, including Ultra exclusives.">Get the full library, including Ultra exclusives.</p></article>';
  }
  function addCatalogueFilters(grid) {
    grid.insertAdjacentHTML('beforebegin', `<div class="rp-catalog-controls">
      <label class="rp-catalog-search">
        <span class="rp-screen-reader" data-i18n="Search tracks">Search tracks</span>
        <input type="search" data-i18n-placeholder="Search tracks" placeholder="Search tracks">
      </label>
      <div class="rp-catalog-filters" role="group" data-i18n-aria-label="Filter by plan" aria-label="Filter by plan">
        <button type="button" data-tier="all" data-i18n="All">All</button>
        <button type="button" data-tier="free">Free</button>
        <button type="button" data-tier="standard">Pro</button>
        <button type="button" data-tier="pro">Ultra</button>
      </div>
    </div>`);
    grid.insertAdjacentHTML('afterend','<p class="rp-catalog-empty" data-i18n="No routines found." role="status" hidden>No routines found.</p>');
    const controls=grid.previousElementSibling;
    const empty=grid.nextElementSibling;
    const search=controls.querySelector('input');
    const buttons=[...controls.querySelectorAll('[data-tier]')];
    const saved = readCatalogueView();
    let tier=buttons.some(button=>button.dataset.tier===saved.tier)?saved.tier:'all';
    search.value=typeof saved.search==='string'?saved.search:'';
    const normalize=value=>value.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    const cards=[...grid.children].filter(card=>card.matches('article')).map(card=>({
      card,title:normalize(card.querySelector('h2')?.textContent||''),
      tier:['free','standard','pro'].find(value=>card.querySelector('.rp-routine-tier-'+value))
    }));
    const remember=()=>{
      try { sessionStorage.setItem(catalogueKey,JSON.stringify({tier,search:search.value,scroll:window.scrollY})); } catch {}
    };
    const render=()=>{
      const words=normalize(search.value).split(' ').filter(Boolean);
      let matches=0;
      for(const entry of cards){
        const visible=(tier==='all'||entry.tier===tier)&&words.every(word=>entry.title.includes(word));
        entry.card.hidden=!visible;
        if(visible)matches++;
      }
      for(const button of buttons)button.setAttribute('aria-pressed',String(button.dataset.tier===tier));
      empty.hidden=matches>0;
    };
    for(const button of buttons)button.addEventListener('click',()=>{
      tier=button.dataset.tier;
      render();
      remember();
    });
    search.addEventListener('input',()=>{render();remember();});
    render();
    window.addEventListener('scroll',remember,{passive:true});
    if(Number.isFinite(saved.scroll)&&saved.scroll>0&&!location.hash){
      const restore=()=>requestAnimationFrame(()=>requestAnimationFrame(()=>window.scrollTo(0,saved.scroll)));
      if(window.frameElement?.classList.contains('rp-frame-pending')){
        const observer=new MutationObserver(()=>{
          if(window.frameElement?.classList.contains('rp-frame-pending'))return;
          observer.disconnect();
          restore();
        });
        observer.observe(window.frameElement,{attributes:true,attributeFilter:['class']});
      }else restore();
    }
  }

  if (document.body.dataset.page === 'routines' || location.pathname.startsWith('/routines/')) {
    document.querySelectorAll('.bundle-card,.cross-sell,.routine-offer,.bundle-offer,.routine-detail-actions').forEach(node => node.remove());
    const grid = document.querySelector('.coming-grid.individual-grid');
    if (grid) {
      for (const [title,slug] of otherRoutines) {
        const link=grid.querySelector('a.routine-detail-link[href="/routines/'+slug+'/"]');
        let card=link?.closest('article');
        if(mediaSlugs.has(slug)){
          const replacement=document.createElement('article');
          replacement.className='standalone-routine available-routine';
          replacement.innerHTML='<div class="individual-card-layout"><img class="individual-performance-video" loading="lazy" decoding="async" alt=""><div><h2></h2><a class="routine-detail-link">Open Routine</a></div></div>';
          replacement.querySelector('img').src=coverPath(slug);
          replacement.querySelector('img').dataset.fullPosterSlug=slug;
          replacement.querySelector('h2').textContent=title;
          replacement.querySelector('a').href=paidPath(slug);
          if(card)card.replaceWith(replacement);else grid.append(replacement);
          card=replacement;
        }
        if(!card||card.querySelector('.rp-routine-tier'))continue;
        card.classList.add('rp-tiered-routine');
        card.insertAdjacentHTML('afterbegin',badgeFor(tierFor(slug)));
      }
      const [title,slug]=promotedRoutine;
      const card=document.createElement('article');
      card.className='standalone-routine available-routine rp-tiered-routine';
      card.innerHTML=badgeFor('standard')+'<div class="individual-card-layout"><img class="individual-performance-video" loading="lazy" alt="" src="/assets/free-videos/'+slug+'.jpg"><div><h2></h2><a class="routine-detail-link" href="'+paidPath(slug)+'">Open Routine</a></div></div>';
      card.querySelector('h2').textContent=title;
      grid.append(card);
      addPackRoutines(grid);
      addFreeRoutines(grid);
      grid.insertAdjacentHTML('beforebegin','<div class="rp-routine-intro"><h1>Individual Routines</h1></div>');
      for(const link of grid.querySelectorAll('a.routine-detail-link'))link.textContent='Open Routine';
      grid.querySelectorAll('.routine-includes').forEach(node=>node.remove());
      addCatalogueFilters(grid);
      const desktopCards=matchMedia('(min-width:1024px) and (hover:hover) and (pointer:fine)');
      grid.addEventListener('click',event=>{
        if(!desktopCards.matches||event.defaultPrevented||event.button!==0||
           event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||
           event.target.closest('a,button,input,select,textarea,summary,video[controls]'))return;
        const card=event.target.closest('article');
        if(card?.parentElement===grid)card.querySelector('a.routine-detail-link[href]')?.click();
      });
      for(const video of grid.querySelectorAll('video[poster]')){
        const poster=document.createElement('img');poster.className=video.className;poster.src=video.poster;poster.alt='';poster.loading='lazy';video.replaceWith(poster);
      }
      document.querySelectorAll('.store-heading').forEach(node => node.remove());
    } else {
      const main=document.querySelector('main');
      const path=/^\/routines\/([a-z0-9-]+)(?:\/index\.html|\/)?$/.exec(location.pathname)?.[1];
      const entry=packRoutines.findIndex(([,id,name])=>id===path||name===path);
      if(main&&(entry>=0||path===promotedRoutine[1]||mediaSlugs.has(path))){
        const number=entry+1;
        const [title,id,slug]=entry>=0?packRoutines[entry]:[pages.get(path)[0],path,path];
        main.dataset.routineSlug=id;
        document.title=title+' — MUKVIK';
        const media=mediaSlugs.has(slug)?previewPath(slug):entry<0||freePackSlugs.has(id)?'/assets/free-videos/'+slug:'/assets/paid-previews-v3/'+id;
        const source=(mediaSlugs.has(slug)?'data-routine-lesson ':'')+'poster="'+media+'.jpg" src="'+media+'.mp4"';
        main.innerHTML='<section class="routine-detail-panel"><p><a href="/routines/">Routines</a></p><h1></h1><video class="routine-detail-video" controls playsinline preload="none" '+source+'></video></section>';
        main.querySelector('h1').textContent=title;
      }
      const section=main?.querySelector('.routine-detail-panel');
      if(section){
        const slug=main.dataset.routineSlug||path;
        const tier=tierFor(slug);
        normalizeRoutineDetail(section,tier);
        addRoutineActions(section,slug,tier==='free');
        addRoutinePager(section);
        addPracticeGuide(section);
      }
      main?.insertAdjacentHTML('beforeend',plan(false,true));
    }
  }

  function markLockedMedia(media,tier,showOffer=true){
    const wrap=document.createElement('div');wrap.className='rp-lock-media';
    const link=document.createElement('a');link.className='rp-video-unlock';link.href='/price/';
    link.textContent='Subscribe to unlock full video';
    const label=document.createElement('small');label.textContent=tier==='pro'?'Ultra routine':'Pro routine';link.append(label);
    media.before(wrap);wrap.append(media);
    if(showOffer)wrap.append(link);
    if(media.tagName==='VIDEO'){
      wrap.dataset.timedPreview='';
      link.append(Object.assign(document.createElement('span'),{className:'rp-preview-lock',innerHTML:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>'}));
      const update=()=>{
        if(wrap.hasAttribute('data-unlock-pending')&&!media.dataset.fullVideo&&media.currentTime>=4.75){
          media.dataset.resumeAfterUnlock=String(!media.paused||media.dataset.resumeAfterUnlock==='true');
          media.pause();media.currentTime=4.7;
        }
        wrap.toggleAttribute('data-preview-locked',media.currentTime>=5&&!wrap.hasAttribute('data-unlocked'));
      };
      for(const event of ['timeupdate','seeking','seeked','loadedmetadata','rp-accesschange'])media.addEventListener(event,update);
      update();
    }

    try{if(localStorage.getItem('mukvik_store_session'))wrap.dataset.unlockPending='';}catch{}
  }
  for(const image of document.querySelectorAll('.individual-grid .individual-performance-video')){
    const tier=image.dataset.fullPosterSlug?tierFor(image.dataset.fullPosterSlug):
      image.closest('article')?.querySelector('.rp-routine-tier-standard')?'standard':null;
    if(tier&&tier!=='free')markLockedMedia(image,tier,false);
    const existing=image.closest('.rp-lock-media');
    if(existing)existing.classList.add('rp-card-media');
    else{
      const media=document.createElement('div');
      media.className='rp-card-media';image.before(media);media.append(image);
    }
  }
  const visibleCovers = [...document.querySelectorAll('.individual-grid > article:not([hidden]) .rp-card-media > img')];
  for (const image of visibleCovers.slice(0, 3)) image.loading = 'eager';
  for (const image of document.querySelectorAll('.individual-grid .rp-card-media > img')) {
    const handleUnavailable = () => {
      const fallback = document.createElement('span');
      fallback.className = 'rp-cover-unavailable';
      fallback.dataset.i18n = 'Preview unavailable';
      fallback.textContent = window.RP_I18N?.t('Preview unavailable') || 'Preview unavailable';
      image.hidden = true;
      image.after(fallback);
      image.addEventListener('load', () => { image.hidden = false; fallback.remove(); }, { once:true });
    };
    if (image.complete && !image.naturalWidth) handleUnavailable();
    else image.addEventListener('error', handleUnavailable, { once:true });
  }
  const detailVideo=document.querySelector('.routine-detail-panel video');
  const detailTier=tierFor(document.querySelector('[data-routine-download]')?.dataset.routineDownload);
  if(detailVideo&&!detailVideo.closest('[data-page="free"]')&&
     !document.querySelector('[data-free-routine-download]')&&detailTier!=='free'&&
     (detailTier==='standard'||detailTier==='pro')){
    markLockedMedia(detailVideo,detailTier);
  }

  // These controls are constructed after the static page has been read.
  const localize=(node,key=node.textContent.trim())=>{node.dataset.i18n=key;};
  for(const [selector,key] of [
    ['.rp-price-link','Price'],['.rp-get-started','Get Started'],['.rp-routine-intro h1','Individual Routines'],
    ['.routine-detail-link','OPEN ROUTINE'],['.routine-detail-panel > p a','ROUTINES']
  ])for(const node of document.querySelectorAll(selector))localize(node,key);
  for(const node of document.querySelectorAll('.rp-plan-copy>p,.rp-plan-kicker,.rp-plan-edition,.rp-plan-price small,.rp-plan-rate-note,.rp-plan-offer > p:not(.rp-plan-name,.rp-plan-price),.rp-plan-features li,.rp-plan-pending,.rp-offer-free a,.rp-pager-direction,.rp-author h2,.rp-author p,.rp-author a'))localize(node);
  for(const node of document.querySelectorAll('.rp-video-unlock')){
    const text=document.createElement('span');
    text.textContent=node.firstChild.textContent;node.firstChild.replaceWith(text);
    localize(text);localize(node.querySelector('small'));
  }
  window.RP_I18N?.ready.then(()=>window.RP_I18N.apply());

  // The plan is inserted by this script, so restore a direct link even when
  // the browser looked for the fragment before the section existed.
  const hash = location.hash;
  if (/^#(?:standard-plan|free-routines|routine-0[1-6])$/.test(hash)) {
    requestAnimationFrame(() => {
      if (location.hash === hash) document.getElementById(hash.slice(1))?.scrollIntoView();
    });
  }
})();
