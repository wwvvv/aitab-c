// Run in Ego with an authenticated local creator upload page opened in the supplied task space.
// Does not save data, change agreement state, or touch either production or staging.
import assert from 'node:assert/strict';
export async function verifyCreatorCategory(page) {
  const url = new URL(await page.url());
  assert.ok(url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname) && url.pathname === '/creator/' && /\/upload$/.test(url.hash));
  await page.reload();
  await page.waitForSelector('text=保存应用资料');
  const state = () => page.evaluate(() => ({
    kind: document.querySelector('label[for="creator-app-kind"] .ant-select-selection-item')?.textContent,
    visibility: [...document.querySelectorAll('label')].find(el => el.textContent.startsWith('可见范围'))?.querySelector('.ant-select-selection-item')?.textContent,
    saveDisabled: [...document.querySelectorAll('button')].find(el => el.textContent.includes('保存应用资料'))?.disabled,
  }));
  const before = await state();
  assert.equal(before.kind,'应用'); assert.equal(before.visibility,'private');
  assert.equal(before.saveDisabled,true,'unsigned creator cannot save');
  await page.click('label[for="creator-app-kind"]');
  await page.click('.ant-select-item-option[title="游戏"]');
  assert.deepEqual(await state(),{...before,kind:'游戏'});
  console.log('PASS: selecting game changes only category; unsigned creator cannot save.');
}
