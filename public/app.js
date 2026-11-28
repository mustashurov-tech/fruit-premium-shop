let products=[], cart=JSON.parse(localStorage.getItem('fruitCart')||'{}');
const tg=window.Telegram?.WebApp;
if(tg){tg.ready();tg.expand();}

async function load(){
  products=await fetch('/api/products').then(r=>r.json());
  renderCategories();
  render('Все');
  updateCart();
}
function renderCategories(){
  const cats=['Все',...new Set(products.map(p=>p.category))];
  document.getElementById('categories').innerHTML=cats.map((c,i)=>`<button class="${i===0?'active':''}" onclick="render('${esc(c)}',this)">${esc(c)}</button>`).join('');
}
function render(cat='Все',btn){
  if(btn){document.querySelectorAll('.chips button').forEach(x=>x.classList.remove('active'));btn.classList.add('active')}
  const list=cat==='Все'?products:products.filter(p=>p.category===cat);
  document.getElementById('catalog').innerHTML=list.map(p=>`
    <article class="card">
      <div class="photo">${p.image?`<img src="${esc(p.image)}" alt="">`:'Фото товара'}</div>
      <div class="body">
        <div class="name">${esc(p.name)}</div>
        <div class="desc">${esc(p.description)}</div>
        <div class="price">${money(p.price)} ₽ <span class="unit">/ ${esc(p.unit)}</span></div>
        <button class="add" onclick="add(${p.id})">В корзину</button>
      </div>
    </article>`).join('');
}
function add(id){
  cart[id]=(cart[id]||0)+1;
  save(); updateCart();
}
function change(id,d){
  cart[id]=(cart[id]||0)+d;
  if(cart[id]<=0) delete cart[id];
  save(); updateCart(); openCart();
}
function save(){localStorage.setItem('fruitCart',JSON.stringify(cart))}
function items(){return Object.entries(cart).map(([id,qty])=>({p:products.find(x=>x.id==id),qty})).filter(x=>x.p)}
function total(){return items().reduce((s,x)=>s+x.p.price*x.qty,0)}
function updateCart(){
  const n=items().reduce((s,x)=>s+x.qty,0);
  document.getElementById('cartbar').hidden=n===0;
  document.getElementById('cartCount').textContent=n;
  document.getElementById('cartTotal').textContent=money(total());
}
function openCart(){
  document.getElementById('cartItems').innerHTML=items().map(x=>`
    <div class="row"><div><b>${esc(x.p.name)}</b><br>${money(x.p.price*x.qty)} ₽</div>
    <div class="qty"><button onclick="change(${x.p.id},-1)">−</button> ${x.qty} <button onclick="change(${x.p.id},1)">+</button></div></div>`).join('');
  document.getElementById('modalTotal').textContent=money(total())+' ₽';
  document.getElementById('cartModal').hidden=false;
}
function closeCart(){document.getElementById('cartModal').hidden=true}
function openCheckout(){if(!items().length)return;closeCart();document.getElementById('checkoutModal').hidden=false}
function closeCheckout(){document.getElementById('checkoutModal').hidden=true}
document.getElementById('checkoutForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const f=new FormData(e.target);
  const data={
    telegram_id:tg?.initDataUnsafe?.user?.id||'',
    customer_name:f.get('name'),phone:f.get('phone'),city:f.get('city'),
    address:f.get('address'),delivery_date:f.get('date'),delivery_time:f.get('time'),
    comment:f.get('comment'),
    items:items().map(x=>({product_id:x.p.id,qty:x.qty}))
  };
  const r=await fetch('/api/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const out=await r.json();
  if(!r.ok){alert(out.error||'Ошибка');return}
  localStorage.removeItem('fruitCart');cart={};updateCart();closeCheckout();
  alert(`Заказ №${out.order_id} принят. Сумма ${money(out.total)} ₽. Оплата при получении.`);
});
function money(n){return new Intl.NumberFormat('ru-RU').format(Math.round(n))}
function esc(s){return String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]))}
const tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
document.querySelector('input[type=date]').min=tomorrow;
load();

const demoReviews = [
  {name:'Анна', text:'Очень понравилось качество фруктов. Всё приехало красивое и свежее.', date:'Недавно'},
  {name:'Михаил', text:'Заказывал премиальный набор в подарок. Упаковка и подбор фруктов отличные.', date:'Недавно'},
  {name:'Елена', text:'Отдельно понравилось, что перед доставкой показали заказ на фото.', date:'Недавно'}
];
function renderReviews(){
  document.getElementById('reviews').innerHTML = demoReviews.map(r=>`
    <article class="review">
      <div class="review-top"><span class="review-name">${esc(r.name)}</span><span class="stars">★★★★★</span></div>
      <div class="review-text">${esc(r.text)}</div>
      <div class="review-date">${esc(r.date)}</div>
    </article>
  `).join('');
}
renderReviews();
