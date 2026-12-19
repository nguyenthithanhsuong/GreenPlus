'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

type Band = { up_to_km: number; per_km: number };
type Config={base_fee:number;per_km:number;min_fee:number;free_from:number;max_radius_km:number;distance_factor:number;distance_bands?:Band[]};
type Store={store_id:string;name:string};
type Result={stores:Store[];storeId:string|null;config:Config|null;updatedAt:string|null;canEdit?:boolean;error?:string};
const fields:[Exclude<keyof Config, 'distance_bands' | 'distance_factor'>,string,string][]=[
  ['base_fee','Phí khởi điểm (VND)','Phí mặc định trước khi tính khoảng cách'],
  ['per_km','Phí mỗi km (VND)','Đơn giá sau bậc cuối, hoặc cho toàn tuyến khi chưa đặt bậc'],
  ['min_fee','Phí tối thiểu (VND)','Không áp dụng khi đủ điều kiện miễn phí'],
  ['free_from','Miễn phí từ tổng tiền hàng (VND)','Nhập 0 để tắt; ngưỡng xét trên tiền hàng sau khuyến mãi'],
  ['max_radius_km','Bán kính giao hàng tối đa (km)','Vượt phạm vi sẽ không nhận đơn'],
];
export default function ShippingSettingsPage() {
  const [stores,setStores]=useState<Store[]>([]);
  const [storeId,setStoreId]=useState('');
  const [config,setConfig]=useState<Config|null>(null);
  const [updatedAt,setUpdatedAt]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [canEdit,setCanEdit]=useState(false);
  const [message,setMessage]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    fetch(`/api/settings/shipping${storeId?`?storeId=${encodeURIComponent(storeId)}`:''}`,{cache:'no-store',signal:controller.signal})
      .then(async response=>{const data=await response.json() as Result;if(!response.ok)throw Error(data.error||'Không tải được cấu hình');return data;})
      .then(data=>{setStores(data.stores);setStoreId(data.storeId??'');setConfig(data.config);setUpdatedAt(data.updatedAt);setCanEdit(data.canEdit===true);setMessage('');})
      .catch(err=>{if(!controller.signal.aborted)setMessage(err instanceof Error?err.message:'Không thể tải cấu hình');});
    return()=>controller.abort();
  },[storeId]);
  async function save() {
    if(!config||!storeId||!canEdit)return;
    setBusy(true);setMessage('');
    try {
      const response=await fetch('/api/settings/shipping',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({storeId,config,updatedAt})});
      const data=await response.json() as {error?:string;updatedAt?:string};
      if(!response.ok)throw Error(data.error||'Lưu thất bại');
      setUpdatedAt(data.updatedAt??null);setMessage('Đã lưu cấu hình phí giao hàng của cửa hàng.');
    }catch(err){setMessage(err instanceof Error?err.message:'Lưu thất bại');}
    finally{setBusy(false);}
  }
  const bands = config?.distance_bands ?? [];
  const lastBandKm = bands.at(-1)?.up_to_km ?? 0;
  function updateBands(distance_bands: Band[]) {
    setConfig(current => current ? { ...current, distance_bands } : current);
  }

  return <main className="min-h-screen bg-[#f3f8f4] px-4 py-8 text-slate-800 sm:px-8">
    <div className="mx-auto max-w-5xl space-y-6">
      <div><Link href="/settings" className="text-sm font-semibold text-emerald-700 hover:underline">← Cài đặt</Link>
      <h1 className="mt-3 text-3xl font-bold tracking-tight md:text-4xl">Cấu hình phí vận chuyển</h1>
      <p className="mt-2 text-base text-slate-600">Phí được tính trên máy chủ, theo cửa hàng. Khách hàng không được tự thay đổi phí khi đặt hàng.</p></div>
      <section className="rounded-3xl border border-emerald-100 bg-white p-5 shadow-sm md:p-8">
        <label htmlFor="store" className="block text-base font-semibold">Cửa hàng</label>
        <select id="store" value={storeId} disabled={busy} onChange={event=>{setConfig(null);setCanEdit(false);setStoreId(event.target.value);}} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base md:max-w-md">
          {stores.map(store=><option value={store.store_id} key={store.store_id}>{store.name}</option>)}
        </select>
        {config?<fieldset disabled={!canEdit || busy} className="mt-7 grid gap-6 md:grid-cols-2">{fields.map(([key,label,help])=><label key={key} className="block"><span className="text-base font-semibold">{label}</span><span className="mt-1 block text-sm text-slate-500">{help}</span>
          <input type="number" min={key==='max_radius_km'?1:0} max={key==='max_radius_km'?100:10000000} step={key==='max_radius_km'?'0.01':'1'} value={config[key]} onChange={e=>setConfig(current=>current?{...current,[key]:Number(e.target.value)}:current)} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-lg focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200"/>
        </label>)}
          <div className="space-y-3 md:col-span-2">
            <h2 className="text-base font-semibold">Bậc phí theo quãng đường</h2>
            <p className="text-sm text-slate-500">Mỗi đơn giá áp dụng cho phần quãng đường trong bậc đó. Nhập các mốc theo thứ tự tăng dần.</p>
            {bands.map((band, index) => (
              <div key={index} className="flex flex-wrap items-end gap-3">
                <label className="text-sm font-medium">Đến km
                  <input type="number" aria-label={`Mốc km bậc ${index + 1}`} min="0.01" max={config.max_radius_km} step="0.01" value={band.up_to_km}
                    onChange={event => updateBands(bands.map((entry, item) => item === index ? { ...entry, up_to_km: Number(event.target.value) } : entry))}
                    className="mt-1 block w-28 rounded-lg border border-slate-300 px-3 py-2" />
                </label>
                <label className="text-sm font-medium">VND mỗi km
                  <input type="number" aria-label={`Đơn giá bậc ${index + 1}`} min="0" max="10000000" step="1" value={band.per_km}
                    onChange={event => updateBands(bands.map((entry, item) => item === index ? { ...entry, per_km: Number(event.target.value) } : entry))}
                    className="mt-1 block w-32 rounded-lg border border-slate-300 px-3 py-2" />
                </label>
                {canEdit && <button type="button" aria-label={`Xóa bậc ${index + 1}`} onClick={() => updateBands(bands.filter((_, item) => item !== index))}
                  className="rounded-lg px-3 py-2 text-sm font-semibold text-red-700">Xóa</button>}
              </div>
            ))}
            {canEdit && <button type="button" disabled={bands.length >= 12 || config.max_radius_km - lastBandKm < 0.02}
              onClick={() => updateBands([...bands, { up_to_km: Math.round((lastBandKm + config.max_radius_km) * 50) / 100, per_km: config.per_km }])}
              className="rounded-lg border border-emerald-300 px-3 py-2 text-sm font-semibold text-emerald-800 disabled:opacity-50">Thêm bậc</button>}
          </div>
        </fieldset>:<p className="mt-6 text-slate-500">Chọn cửa hàng để xem cấu hình.</p>}
        <p className="mt-6 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900">Phí dựa trên quãng đường lái xe thực tế. Ngưỡng miễn phí {config?.free_from ? 'đang bật từ ' + new Intl.NumberFormat('vi-VN').format(config.free_from) + ' VND tiền hàng sau khuyến mãi' : 'đang tắt'}. Cửa hàng cần có tọa độ và tuyến giao hợp lệ.</p>
        {message&&<p role="status" className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{message}</p>}
        {canEdit && <button type="button" onClick={save} disabled={!config||busy} className="mt-6 rounded-xl bg-emerald-700 px-7 py-3 text-base font-bold text-white transition hover:bg-emerald-800 disabled:opacity-50">{busy?'Đang lưu...':'Lưu quy tắc phí vận chuyển'}</button>}
      </section>
    </div>
  </main>;
}
