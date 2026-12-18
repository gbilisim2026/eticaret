function refreshIcons(){
  if(window.lucide) lucide.createIcons({attrs:{'stroke-width':1.8}});
}

document.addEventListener('DOMContentLoaded',()=>{
  refreshIcons();

  const revealObserver=new IntersectionObserver(entries=>{
    entries.forEach(entry=>{
      if(entry.isIntersecting){
        entry.target.classList.add('is-visible');
        revealObserver.unobserve(entry.target);
      }
    });
  },{threshold:.12});

  document.querySelectorAll('.card,.panel,.section-head').forEach(el=>revealObserver.observe(el));

  const hero=document.querySelector('.hero-inner');
  if(hero){
    hero.addEventListener('mousemove',event=>{
      const rect=hero.getBoundingClientRect();
      const x=(event.clientX-rect.left)/rect.width;
      const y=(event.clientY-rect.top)/rect.height;
      hero.style.backgroundPosition=`${58+x*4}% ${56-y*2}%`;
    });
    hero.addEventListener('mouseleave',()=>{hero.style.backgroundPosition='center 56%'});
  }
});

