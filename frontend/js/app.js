const API='/api';
let csrfToken='',currentUser=null,bootReady=Promise.resolve();
async function api(path,options={}){if(!options.headers)options.headers={};if(!['GET','HEAD'].includes(options.method||'GET'))options.headers['X-CSRF-Token']=csrfToken;if(options.body&&typeof options.body==='object'){options.headers['Content-Type']='application/json';options.body=JSON.stringify(options.body)}const r=await fetch(API+path,options);const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.error||'İşlem gerçekleştirilemedi');return data}
async function boot(){const csrf=await api('/csrf');csrfToken=csrf.csrfToken;const me=await api('/me');currentUser=me.user;document.querySelectorAll('[data-auth]').forEach(e=>e.hidden=!currentUser);document.querySelectorAll('[data-guest]').forEach(e=>e.hidden=!!currentUser);updateCartCount();bindTheme()}
async function updateCartCount(){try{const c=await api('/cart');const b=document.querySelector('[data-cart-count]');if(b)b.textContent=c.count}catch(e){}}
function toast(message){let el=document.querySelector('.toast');if(!el){el=document.createElement('div');el.className='toast';document.body.append(el)}el.textContent=message;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),2600)}
function bindTheme(){
  const saved=localStorage.getItem('theme');
  if(saved==='dark')document.body.classList.add('dark');
  document.querySelectorAll('[data-theme]').forEach(button=>{
    button.onclick=()=>{
      document.body.classList.toggle('dark');
      const theme=document.body.classList.contains('dark')?'dark':'light';
      localStorage.setItem('theme',theme);
      button.setAttribute('aria-pressed',theme==='dark'?'true':'false');
      refreshIcons();
    };
  });
}
function money(n){return new Intl.NumberFormat('tr-TR',{style:'currency',currency:'TRY',maximumFractionDigits:0}).format(n)}
function productCard(p){const price=p.sale_price||p.price;const fallback='https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=900&auto=format&fit=crop';return `<article class="card"><a href="product-detail.html?id=${p.id}"><div class="product-media"><img src="${p.image||p.images?.[0]?.url||fallback}" alt="${p.name} - Nova Market" loading="lazy" referrerpolicy="no-referrer"><button class="icon-btn heart" type="button" data-favorite="${p.id}" title="Favorilere ekle"><i data-lucide="heart"></i></button></div></a><div class="product-info"><span class="brand">${p.brand||p.category_name||'Nova'}</span><h3><a href="product-detail.html?id=${p.id}">${p.name}</a></h3><div class="rating"><i data-lucide="star" style="width:14px;height:14px;fill:currentColor"></i> ${p.average_rating||'Yeni'} <span style="color:var(--muted)">(${p.review_count||0})</span></div><div class="price-row"><span class="price">${money(price)}</span>${p.sale_price?`<span class="old-price">${money(p.price)}</span>`:''}</div><div class="card-actions"><button class="btn" data-add="${p.id}"><i data-lucide="shopping-bag" style="width:16px;height:16px"></i> Sepete ekle</button><a class="btn secondary" style="display:grid;place-items:center" href="product-detail.html?id=${p.id}#reviews" title="Yorum yap"><i data-lucide="message-square-more"></i></a></div></div></article>`}
async function addToCart(id,qty=1){try{await api('/cart/items',{method:'POST',body:{productId:Number(id),quantity:qty}});await updateCartCount();toast('Ürün sepete eklendi')}catch(e){toast(e.message)}}
document.addEventListener('click',async e=>{const add=e.target.closest('[data-add]');if(add){e.preventDefault();addToCart(add.dataset.add)}const fav=e.target.closest('[data-favorite]');if(fav){e.preventEvent?.();if(!currentUser){location.href='login.html';return}try{await api('/favorites/'+fav.dataset.favorite,{method:'POST'});toast('Favorilere eklendi')}catch(err){toast(err.message)}}});
document.addEventListener('DOMContentLoaded',()=>{bootReady=boot();if(window.lucide)lucide.createIcons({attrs:{'stroke-width':1.8}})});
