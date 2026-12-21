import { roadDistanceMeters } from './road-routing.mjs';

/** GreenPlus shipping fee: server-authoritative, VND integer, tenant-scoped. */
export const DEFAULT_SHIPPING = Object.freeze({base_fee:15000,per_km:3000,min_fee:15000,free_from:0,max_radius_km:25,distance_factor:1.25});
const keys=[...Object.keys(DEFAULT_SHIPPING),'distance_bands'];
const validAmount=(value,max)=>typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<=max;
export function normalizeShippingConfig(input, {strict=false}={}) {
  if(input==null) return {...DEFAULT_SHIPPING};
  if(typeof input!=='object'||Array.isArray(input)) throw new TypeError('Invalid store shipping config');
  if(strict && Object.keys(input).some(k=>!keys.includes(k)))throw new TypeError('Unknown shipping setting');
  const result={...DEFAULT_SHIPPING};
  for(const k of ['base_fee','per_km','min_fee','free_from'])if(input[k]!==undefined){if(!validAmount(input[k],10000000))throw new TypeError(`Invalid shipping ${k}`);result[k]=input[k];}
  for(const k of ['max_radius_km','distance_factor'])if(input[k]!==undefined){if(typeof input[k]!=='number'||!Number.isFinite(input[k])||input[k]<(k==='max_radius_km'?1:1)||input[k]>(k==='max_radius_km'?100:3))throw new TypeError(`Invalid shipping ${k}`);result[k]=input[k];}
  if (input.distance_bands !== undefined) {
    if (!Array.isArray(input.distance_bands) || input.distance_bands.length > 12) throw new TypeError('Invalid shipping distance bands');
    let previous = 0;
    result.distance_bands = input.distance_bands.map(band => {
      if (!band || typeof band !== 'object' || Array.isArray(band) ||
          Object.keys(band).some(key => key !== 'up_to_km' && key !== 'per_km') ||
          !Number.isFinite(band.up_to_km) || band.up_to_km <= previous || band.up_to_km > result.max_radius_km ||
          !validAmount(band.per_km, 10000000)) throw new TypeError('Invalid shipping distance band');
      previous = band.up_to_km;
      return { up_to_km: band.up_to_km, per_km: band.per_km };
    });
  }
  return result;
}
function validCoord(lat,lon){return typeof lat==='number'&&Number.isFinite(lat)&&Math.abs(lat)<=90&&typeof lon==='number'&&Number.isFinite(lon)&&Math.abs(lon)<=180;}
export function distanceKm(origin,destination,factor=1) {
  if(!origin||!destination||!validCoord(origin.latitude,origin.longitude)||!validCoord(destination.latitude,destination.longitude))return null;
  const rad=Math.PI/180;
  const deltaLat=(destination.latitude-origin.latitude)*rad;
  const deltaLon=(destination.longitude-origin.longitude)*rad;
  const a=Math.sin(deltaLat/2)**2+Math.cos(origin.latitude*rad)*Math.cos(destination.latitude*rad)*Math.sin(deltaLon/2)**2;
  return Math.round(6371*2*Math.atan2(Math.sqrt(a),Math.sqrt(Math.max(0,1-a)))*factor*100)/100;
}
function quoteDistance(feeConfig, distance, kind, cartSubtotal) {
  if(distance!==null&&distance>feeConfig.max_radius_km) {
    const err=new RangeError('Địa chỉ ngoài bán kính giao hàng');err.status=422;throw err;
  }
  const subtotal=Number.isFinite(cartSubtotal)&&cartSubtotal>=0?cartSubtotal:null;
  const free=subtotal!==null&&feeConfig.free_from>0&&subtotal>=feeConfig.free_from;
  let distanceFee = 0;
  let previous = 0;
  for (const band of feeConfig.distance_bands ?? []) {
    if (distance === null || distance <= previous) break;
    const end = Math.min(distance, band.up_to_km);
    distanceFee += (end - previous) * band.per_km;
    previous = end;
  }
  distanceFee += Math.max(0, (distance ?? 0) - previous) * feeConfig.per_km;
  distanceFee = Math.ceil(distanceFee / 1000) * 1000;
  const amount=free?0:Math.max(feeConfig.min_fee,feeConfig.base_fee+distanceFee);
  return {fee:amount,distance_km:distance,distance_kind:kind,currency:'VND',free,config:feeConfig};
}

export function quoteShipping(config,store,destination,{cartSubtotal}={}) {
  const feeConfig = normalizeShippingConfig(config);
  const estimate = distanceKm(store, destination, feeConfig.distance_factor);
  return quoteDistance(feeConfig, estimate, estimate === null ? 'flat_fallback' : 'straight_line_estimate', cartSubtotal);
}

export async function quoteRoutedShipping(config, store, destination, { cartSubtotal, ...routing } = {}) {
  const feeConfig = normalizeShippingConfig(config);
  const meters = await roadDistanceMeters(store, destination, routing);
  return {...quoteDistance(feeConfig, meters / 1000, 'road_route', cartSubtotal),distance_meters:meters};
}
