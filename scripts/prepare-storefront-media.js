'use strict';

function prepareStorefrontMedia(html) {
  // Routine Pack's gallery reuses the thumbnail buttons, but owns its own player.
  if (html.includes('home-video-section') && html.includes('storefront-refresh.js')) {
    html = html.replace(/<video\b[^>]*\bid="routine-player"[^>]*>[\s\S]*?<\/video>/g, '');
  }
  if (html.includes('class="rp-hero-product"') && html.includes('class="rp-hero"')
      && html.includes('storefront-refresh.js')) {
    const preview = '/assets/free-videos/work-it-x-candy-shop';
    const card = `<section class="rp-featured-routine" aria-labelledby="rp-featured-title">
      <div class="rp-featured-copy">
        <h2 id="rp-featured-title">Work It × Candy Shop</h2>
        <a href="/free/work-it-x-candy-shop/" data-i18n="Open free routine">Open free routine</a>
      </div>
      <video controls playsinline preload="none" poster="${preview}.jpg" src="${preview}.mp4" aria-labelledby="rp-featured-title"></video>
    </section>`;
    html = html.replace('class="rp-hero"', 'class="rp-hero rp-hero-featured"')
      .replace('<div class="rp-hero-product">', card + '<div class="rp-hero-product">')
      .replace(/<img\b[^>]*src="\/assets\/routine-pack-cutout-logo\.png"[^>]*>/g, '');
  }
  return html
    .replace(/(<img\b[^>]*src="\/assets\/videos\/(?:poster-\d+|home-performance-[^"]+)\.jpg"[^>]*>)/g,
      image => /\sloading=/.test(image) ? image : image.replace('<img', '<img loading="lazy" decoding="async"'));
}

module.exports = { prepareStorefrontMedia };
