"use client";
import { useEffect, useRef, useState } from "react";

type CardResponse = { qr?: string; expiresInSeconds?: number; error?: string };
export default function ClubDigitalCard({subscriptionId,status}:{subscriptionId:string;status:string}) {
 const [qr,setQr]=useState<string|null>(null),[remaining,setRemaining]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const requestId=useRef(0);
 useEffect(()=>{if(remaining<=0)return;const t=window.setInterval(()=>setRemaining(v=>Math.max(0,v-1)),1000);return()=>window.clearInterval(t)},[remaining>0]);
 useEffect(()=>()=>{requestId.current++},[]);
 const eligible=status==='active'||status==='cancel_at_period_end';
 async function issue(){if(busy)return;setBusy(true);setQr(null);setRemaining(0);setError('');const id=++requestId.current;
  try{const response=await fetch('/api/clubes/portal/carteirinha',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',cache:'no-store',body:JSON.stringify({subscriptionId})});
   const data:CardResponse=await response.json();if(id!==requestId.current)return;
   if(!response.ok||!data.qr||!data.expiresInSeconds)throw new Error(data.error||'Não foi possível emitir a carteirinha.');
   setQr(data.qr);setRemaining(Math.min(300,Math.max(1,Math.floor(data.expiresInSeconds))));
  }catch(e){if(id===requestId.current)setError(e instanceof Error?e.message:'Falha de conexão.')}finally{if(id===requestId.current)setBusy(false)}
 }
 return <section className="mt-4 border-t pt-4" aria-label="Carteirinha digital">
  <p className="mb-2 font-semibold">Carteirinha digital</p>
  {!eligible?<p className="text-sm text-amber-700">A carteirinha estará disponível quando a assinatura estiver ativa.</p>:<>
   <button type="button" onClick={issue} disabled={busy} className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy?'Gerando…':qr?'Gerar novo código':'Exibir QR Code'}</button>
   {qr&&remaining>0&&<div className="mt-4 flex flex-col items-start gap-2"><img src={qr} alt="QR Code temporário da carteirinha" width={240} height={240} className="max-w-full rounded-lg border p-2"/><p role="timer" className="text-sm">Expira em {remaining} segundo(s)</p><p className="text-xs text-slate-600">Apresente o código ao funcionário. Uso único.</p></div>}
   {qr&&remaining===0&&<p role="status" className="mt-2 text-sm text-amber-700">Código expirado. Gere outro para entrar.</p>}
   {error&&<p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
  </>}
 </section>
}
