const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');

test('the Stage stylesheet is presentation only',()=>{
  const css=read('web/storefront-stage.css');
  assert.ok(css.length>1000);
  // No copy, prices or remote resources may live in the visual layer.
  assert.doesNotMatch(css,/content:\s*"[^"]*[A-Za-z$][^"]*"/);
  assert.doesNotMatch(css,/url\(\s*["']?https?:/);
  assert.doesNotMatch(css,/@import/);
  assert.equal((css.match(/\{/g)||[]).length,(css.match(/\}/g)||[]).length);
});

test('the build loads the Stage stylesheet after the design stylesheet on every page',()=>{
  const build=read('sync-assets.js');
  const design=build.split("if(!html.includes('/storefront-design.css'))").length-1;
  const stage=build.split("if(!html.includes('/storefront-stage.css'))").length-1;
  assert.ok(design>=2);
  assert.equal(stage,design);
  for(const chunk of build.split("if(!html.includes('/storefront-design.css'))").slice(1)){
    assert.match(chunk.split('\n').slice(0,3).join('\n'),/storefront-stage\.css\?v=\d+/);
  }
});

test('the home library summary prints the shared tier counts and no prices',()=>{
  const script=read('web/storefront-refresh.js');
  const start=script.indexOf("const homeMain=document.querySelector('main.rp-home')");
  assert.ok(start>0);
  const block=script.slice(start,script.indexOf("if (/^\\/price",start));
  // One source of truth: the counts the plan cards already use, fed by imported routine media.
  for(const source of ['tierCounts[tier]','tierCounts.free+tierCounts.standard+tierCounts.pro','plan(false)','catalogueKey']){
    assert.ok(block.includes(source),source);
  }
  assert.match(script,/newRoutines\.filter\(routine => routine\.tier === 'pro'\)/);
  assert.doesNotMatch(block,/<b>\d/);
  assert.doesNotMatch(block,/\$\d/);
  assert.doesNotMatch(block,/st-rail-track|st-card/);
  assert.match(block,/rails\.insertAdjacentHTML\('afterend',plan\(false\)\)/);
});

test('plan sign-up buttons are translated in every locale the base dictionary misses', () => {
  const backfill = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'storefront-backfill-messages.json'), 'utf8'));
  for (const locale of ['de', 'es', 'th', 'id', 'ar', 'hi', 'it', 'pt-BR', 'ja', 'nl', 'pl']) {
    for (const tier of ['Pro', 'Ultra']) {
      const text = backfill[locale]['Create your ' + tier + ' account'];
      assert.ok(text && text.includes(tier), locale + ' ' + tier);
    }
  }
});

test('the stage layer keeps the looping background video visible', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'web', 'storefront-stage.css'), 'utf8');
  assert.doesNotMatch(css, /rp-wide-background>\*[^{]*\{[^}]*display:none/);
  assert.doesNotMatch(css, /rp-hero-background[^{]*\{[^}]*display:none/);
});

test('the hero headline uses exclamation marks and is translated everywhere', () => {
  const backfill = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'storefront-backfill-messages.json'), 'utf8'));
  for (const file of ['web/storefront-refresh.js', 'sync-assets.js']) {
    const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    assert.match(source, /data-i18n="Watch!">WATCH!</);
    assert.doesNotMatch(source, /data-i18n="Watch\."/);
  }
  for (const [locale, messages] of Object.entries(backfill)) {
    for (const key of ['Watch!', 'Practice!', 'Perform!']) assert.match(messages[key] || '', /[!！]$/, locale + ' ' + key);
  }
});

test('catalogue cards keep their height in Safari and plan prices show no slash', () => {
  const css = read('web/storefront-stage.css');
  // The row height must come from in-flow content: WebKit collapses rows sized only by aspect-ratio.
  assert.match(css, /article\.standalone-routine:before\{[^}]*padding:177\.78% 0 0!important/);
  assert.match(css, /\.rp-catalog-filters button\{[^}]*white-space:nowrap!important/);
  const source = read('web/storefront-refresh.js');
  assert.match(source, /<small>month<\/small>/);
  assert.doesNotMatch(source, /<small>\/ month<\/small>/);
});

test('routine page buttons never break a label inside a word', () => {
  const css = read('web/storefront-stage.css');
  assert.match(css, /\.rp-detail-controls>\.store-button\{[^}]*white-space:nowrap!important/);
  assert.match(css, /\.rp-detail-controls\{[^}]*display:flex!important[^}]*width:auto!important/);
});

test('the routine page video carries no ring that could mismatch its rounded corners', () => {
  const css = read('web/storefront-stage.css');
  assert.match(css, /\.rp-routine-player-row video\{border:0!important[^}]*border-radius:24px!important/);
});
