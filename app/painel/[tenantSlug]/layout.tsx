import { authorizedEstablishment } from "@/lib/panel-server";
export default async function EstablishmentLayout({children,params}:{children:React.ReactNode;params:Promise<{tenantSlug:string}>}) {
 const {tenantSlug}=await params; await authorizedEstablishment(tenantSlug);
 return <div key={tenantSlug}>{children}</div>;
}
