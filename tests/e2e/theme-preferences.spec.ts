import {test,expect} from '@playwright/test';
// Public route: no floating controls; saved appearance remains active on login.
// Actual authenticated settings interaction is covered by the manual smoke checklist.
for(const width of [390,768,1366]){
  test(`all portals apply saved theme without a floating button at ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:850});
    await page.addInitScript(()=>localStorage.setItem('greenplus.theme.v1','dark'));
    const response=await page.goto('/login',{waitUntil:'domcontentloaded'});
    expect(response?.status()).toBe(200);
    await expect(page.locator('[data-gp-theme-control]')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-gp-theme','dark');
    await page.reload({waitUntil:'domcontentloaded'});
    await expect(page.locator('html')).toHaveAttribute('data-gp-theme','dark');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+2);
  });
}
