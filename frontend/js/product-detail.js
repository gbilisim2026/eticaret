document.addEventListener('DOMContentLoaded', async () => {
  const id = new URLSearchParams(location.search).get('id');
  const detail = document.getElementById('detail');

  if (!id) {
    location.href = '404.html';
    return;
  }

  try {
    const product = await api('/products/' + id);
    const images = product.images?.length
      ? product.images
      : [{ url: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=900&auto=format&fit=crop' }];

    detail.innerHTML = `
      <div class="detail-layout">
        <div>
          <img class="detail-image" id="mainImage" src="${images[0].url}" alt="${product.name}">
          <div class="thumbs">
            ${images.map((image, index) => `<img class="${index === 0 ? 'active' : ''}" data-image="${image.url}" src="${image.url}" alt="${product.name} ${index + 1}">`).join('')}
          </div>
        </div>
        <div>
          <span class="brand">${product.brand || ''}</span>
          <h1 style="font-size:38px;margin:10px 0">${product.name}</h1>
          <div class="rating">★ ${product.average_rating || 'Yeni'} · ${product.review_count || 0} değerlendirme</div>
          <div style="margin:20px 0">
            <span class="detail-price">${money(product.sale_price || product.price)}</span>
            ${product.sale_price ? ` <span class="old-price">${money(product.price)}</span>` : ''}
          </div>
          <p style="color:var(--muted);line-height:1.7">${product.description || ''}</p>
          <p><b>Stok:</b> ${product.stock > 0 ? 'Stokta (' + product.stock + ')' : 'Tükendi'}</p>
          <div class="field"><label>Adet</label><input id="qty" type="number" value="1" min="1" max="${product.stock}"></div>
          <div style="display:grid;grid-template-columns:1fr 44px;gap:8px;margin-top:14px">
            <button class="btn" id="detailAdd">Sepete ekle</button>
            <button class="btn secondary" id="detailFav" title="Favorilere ekle">♡</button>
          </div>
        </div>
      </div>
      <section class="section">
        <h2>Ürün özellikleri</h2>
        <p>${(product.features || '').replaceAll('|', ' · ')}</p>
        <h2 id="reviews">Yorumlar</h2>
        <div>
          ${product.reviews?.length ? product.reviews.map(review => `<div class="review"><b>${review.first_name} ${review.last_name}</b> <span class="rating">★ ${review.rating}</span><p>${review.comment || ''}</p></div>`).join('') : '<p>Henüz yorum bulunmuyor.</p>'}
        </div>
        <div id="review-action" class="panel" style="margin-top:20px">
          <h3>Ürünü değerlendirin</h3>
          <button class="btn" id="openReview" type="button">Yorum yap</button>
        </div>
      </section>`;

    document.querySelectorAll('[data-image]').forEach(thumbnail => {
      thumbnail.onclick = () => {
        document.querySelectorAll('[data-image]').forEach(item => item.classList.remove('active'));
        thumbnail.classList.add('active');
        document.getElementById('mainImage').src = thumbnail.dataset.image;
      };
    });

    document.getElementById('detailAdd').onclick = () => {
      addToCart(id, Number(document.getElementById('qty').value));
    };

    document.getElementById('detailFav').onclick = async () => {
      if (!currentUser) {
        location.href = 'login.html';
        return;
      }
      await api('/favorites/' + id, { method: 'POST' });
      toast('Favorilere eklendi');
    };

    document.getElementById('openReview').onclick = async () => {
      if (!currentUser) {
        location.href = 'login.html';
        return;
      }

      try {
        const eligibility = await api('/reviews/eligibility/' + id);
        if (!eligibility.purchased) {
          toast('Yorum yapmak için önce bu ürünü satın almalısınız');
          return;
        }
        if (eligibility.reviewed) {
          toast('Bu ürüne daha önce yorum yaptınız');
          return;
        }

        const action = document.getElementById('review-action');
        action.innerHTML = `
          <h3>Değerlendirmenizi yazın</h3>
          <form id="reviewForm" class="form">
            <div class="field"><label>Puan</label><select name="rating" required><option value="5">5 - Çok iyi</option><option value="4">4 - İyi</option><option value="3">3 - Orta</option><option value="2">2 - Kötü</option><option value="1">1 - Çok kötü</option></select></div>
            <div class="field"><label>Yorumunuz</label><textarea name="comment" required placeholder="Ürün deneyiminizi paylaşın"></textarea></div>
            <button class="btn" type="submit">Değerlendirmeyi gönder</button>
          </form>`;

        document.getElementById('reviewForm').onsubmit = async event => {
          event.preventDefault();
          const formData = new FormData(event.target);
          try {
            await api('/reviews', { method: 'POST', body: { productId: Number(id), rating: Number(formData.get('rating')), comment: formData.get('comment') } });
            toast('Değerlendirmeniz kaydedildi');
            setTimeout(() => location.reload(), 700);
          } catch (error) {
            toast(error.message);
          }
        };
      } catch (error) {
        toast(error.message);
      }
    };
  } catch (error) {
    detail.innerHTML = '<div class="empty"><h2>Ürün bulunamadı</h2><a class="btn" href="products.html">Ürünlere dön</a></div>';
  }
});
