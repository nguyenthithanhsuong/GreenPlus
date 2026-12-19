import {test,expect} from '@playwright/test';
test('manager portal exposes login and protects operational APIs',async({page,request})=>{
 await page.goto('/login');
 await expect(page.getByLabel(/email/i).first()).toBeVisible();
 const response=await request.get('/api/users');
 expect([401,403]).toContain(response.status());
 const health=await request.get('/api/health');
 expect(await health.json()).toMatchObject({status:'ok',service:'web-manager'});
 const platform=await request.get('/api/platform/dashboard');
 expect([401,403]).toContain(platform.status());
});
test('existing manager can access their store',async({page})=>{
 test.skip(!process.env.GREENPLUS_E2E_MANAGER_EMAIL||!process.env.GREENPLUS_E2E_MANAGER_PASSWORD,'Requires local manager credentials');
 await page.goto('/login');
 await page.getByLabel(/email/i).first().fill(process.env.GREENPLUS_E2E_MANAGER_EMAIL!);
 await page.getByLabel('Mật khẩu',{exact:true}).fill(process.env.GREENPLUS_E2E_MANAGER_PASSWORD!);
 await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
 await expect(page).toHaveURL(/\/dashboard/);
});
