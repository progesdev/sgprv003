/* SGPR — Navigation mobile et comportement des vidéos existantes. */
(function(){
  var reduce=window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var hasIO="IntersectionObserver" in window;

  /* ---------- 4. Navbar mobile : lien actif visible ---------- */
  var nav=document.querySelector('header.sgpr-shared-nav');
  var active=nav&&nav.querySelector('a.active');
  if(nav&&active&&nav.scrollWidth>nav.clientWidth){
    var over=active.offsetLeft+active.offsetWidth-nav.clientWidth;
    if(over>0)nav.scrollLeft=over;
  }

  /* ---------- 5. Vidéos (page Nouveautés) ---------- */
  /* Lecture automatique, sans son, en boucle et sans barre de contrôle.
     Un clic sur une vidéo affiche sa barre de contrôle (lecture, son, plein écran). */
  var videos=[].slice.call(document.querySelectorAll('video[data-sgpr-video]'));
  function tryPlay(v){v.muted=true;var p=v.play();if(p&&p.catch)p.catch(function(){v.controls=true;});}
  videos.forEach(function(v){
    v.muted=true;
    v.addEventListener('click',function(e){
      if(!v.controls){e.preventDefault();v.controls=true;v.classList.add('nv-open');}
    });
    /* Si le son est activé sur une vidéo, les autres repassent en muet */
    v.addEventListener('volumechange',function(){
      if(!v.muted)videos.forEach(function(o){if(o!==v)o.muted=true;});
    });
    /* Mise en pause manuelle respectée : la vidéo ne repart pas toute seule */
    v.addEventListener('pause',function(){
      if(v.__sxAuto){v.__sxAuto=false;return;}      /* pause automatique (hors écran) */
      v.__sxUserPaused=v.controls;
    });
    v.addEventListener('play',function(){v.__sxUserPaused=false;});
  });
  if(reduce){
    /* Animations réduites demandées : pas de lecture automatique */
    videos.forEach(function(v){v.removeAttribute('autoplay');v.pause();v.controls=true;});
  }else if(videos.length&&hasIO){
    /* Ne lit que les vidéos visibles à l'écran (économie de batterie et de données) */
    var vio=new IntersectionObserver(function(entries){
      entries.forEach(function(e){
        var v=e.target;
        if(e.isIntersecting){if(v.paused&&!v.__sxUserPaused)tryPlay(v);}
        else if(!v.paused){v.__sxAuto=true;v.pause();}
      });
    },{threshold:0,rootMargin:'-10% 0px -10% 0px'});
    videos.forEach(function(v){vio.observe(v);});
  }else{
    videos.forEach(tryPlay);
  }
})();

/* ---------- Bouton WhatsApp flottant (toutes les pages) ---------- */
(function(){
  if(document.querySelector('.sgpr-whatsapp'))return;
  var a=document.createElement('a');
  a.className='sgpr-whatsapp';
  a.href='https://wa.me/21655000748?text='+encodeURIComponent('Bonjour, je vous contacte depuis le site SGPR.');
  a.target='_blank';a.rel='noopener';
  a.setAttribute('aria-label','Nous contacter sur WhatsApp');
  a.innerHTML='<svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><path fill="#fff" d="M16.04 3C8.86 3 3.03 8.82 3.03 16c0 2.29.6 4.53 1.74 6.5L3 29l6.68-1.75A12.96 12.96 0 0 0 16.04 29C23.2 29 29 23.18 29 16S23.2 3 16.04 3zm0 23.8c-1.98 0-3.92-.53-5.61-1.53l-.4-.24-3.96 1.04 1.06-3.86-.26-.4A10.77 10.77 0 0 1 5.2 16c0-5.97 4.86-10.83 10.84-10.83 5.97 0 10.8 4.86 10.8 10.83 0 5.98-4.83 10.8-10.8 10.8zm5.93-8.1c-.33-.16-1.93-.95-2.23-1.06-.3-.11-.52-.16-.73.16-.22.33-.84 1.06-1.03 1.27-.19.22-.38.25-.7.08-.33-.16-1.38-.51-2.62-1.62-.97-.86-1.62-1.93-1.81-2.26-.19-.33-.02-.5.14-.67.15-.15.33-.38.49-.57.16-.19.22-.33.33-.54.11-.22.05-.41-.03-.57-.08-.16-.73-1.77-1-2.42-.27-.64-.54-.55-.73-.56h-.62c-.22 0-.57.08-.87.41-.3.33-1.14 1.11-1.14 2.71 0 1.6 1.17 3.15 1.33 3.36.16.22 2.3 3.5 5.56 4.91.78.34 1.39.54 1.86.69.78.25 1.49.21 2.05.13.63-.09 1.93-.79 2.2-1.55.27-.76.27-1.42.19-1.55-.08-.14-.3-.22-.62-.38z"/></svg>';
  document.body.appendChild(a);
})();
