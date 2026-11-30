import { ArrowUpRight, Mail } from "lucide-react";
import Link from "next/link";
import { CookiePreferencesButton } from "@/components/features/consent/cookie-preferences-button";

const groupClass = "mt-4 space-y-3 text-xs leading-5 text-white/65";
const footerLinkClass = "block transition hover:text-white focus-visible:text-white";

export function Footer({ variant = "business" }: { variant?: "business" | "club" }) {
  const club = variant === "club";
  return (
    <footer id={club ? undefined : "contato"} className="landing-section bg-brand-dark text-white">
      <div className="mx-auto max-w-[1240px] px-4 pb-8 pt-12 sm:px-8 sm:pb-10 sm:pt-16 lg:px-10">
        <div className="grid gap-9 sm:grid-cols-2 lg:grid-cols-[1.45fr_.8fr_.8fr_.85fr_.75fr] lg:gap-8">
          <div className="max-w-[320px]">
            <Link href={club ? "/clubes/portal" : "/"} className="inline-flex items-center gap-2.5 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
              <img src="/brand/leaf-logo.svg" alt="" aria-hidden="true" className="h-8 w-8 object-contain" />
              <span className="text-lg font-extrabold tracking-[-.05em] text-white">FolhaAgenda</span>
            </Link>
            <p className="mt-4 text-sm leading-6 text-white/65">{club ? "Benefícios e assinaturas organizados no mesmo lugar." : "Agendamentos e rotina de atendimento, em uma agenda feita para acompanhar você."}</p>
            <a href="mailto:contato@folhaagenda.com.br?subject=Contato%20FolhaAgenda" className="mt-4 inline-flex items-center gap-2 text-xs font-bold text-white transition hover:text-brand"><Mail className="h-4 w-4" />contato@folhaagenda.com.br</a>
          </div>

          {club ? <>
            <div><h2 className="text-xs font-extrabold uppercase tracking-[.12em] text-white">Para clientes</h2><div className={groupClass}><Link className={footerLinkClass} href="/clubes/portal">Encontrar clubes</Link><Link className={footerLinkClass} href="/clubes/minha-conta">Minhas assinaturas</Link><p>Para agendar, use o link enviado pelo estabelecimento.</p></div></div>
            <div><h2 className="text-xs font-extrabold uppercase tracking-[.12em] text-white">Ajuda e legal</h2><div className={groupClass}><a className={footerLinkClass} href="mailto:contato@folhaagenda.com.br?subject=Ajuda%20com%20clubes">Falar com suporte</a><Link className={footerLinkClass} href="/legal?origem=clubes">Termos de uso</Link><Link className={footerLinkClass} href="/cookies?origem=clubes">Privacidade e cookies</Link><CookiePreferencesButton className={`${footerLinkClass} text-left`} /></div></div>
            <div className="lg:col-span-2"><h2 className="text-xs font-extrabold uppercase tracking-[.12em] text-white">Conheça o produto</h2><div className={groupClass}><Link className={footerLinkClass} href="/">FolhaAgenda para negócios</Link><Link className={footerLinkClass} href="/clubes-para-negocios">Clubes para negócios</Link></div></div>
          </> : <>
            <div><h2 className="text-xs font-extrabold uppercase tracking-[.12em] text-white">Produto</h2><div className={groupClass}><Link className={footerLinkClass} href="/#recursos">Recursos</Link><Link className={footerLinkClass} href="/#como-funciona">Como funciona</Link><Link className={footerLinkClass} href="/funcionalidades">Funcionalidades</Link><Link className={footerLinkClass} href="/#clubes">Clubes de assinatura</Link><Link className={footerLinkClass} href="/precos#planos">Planos e preços</Link></div></div>
            <div><h2 className="text-xs font-extrabold uppercase tracking-[.12em] text-white">Para clientes</h2><div className={groupClass}><Link className={footerLinkClass} href="/clubes/portal">Encontrar clubes</Link><Link className={footerLinkClass} href="/clubes/minha-conta">Minhas assinaturas</Link></div></div>
            <div><h2 className="text-xs font-extrabold uppercase tracking-[.12em] text-white">Ajuda</h2><div className={groupClass}><Link className={footerLinkClass} href="/cadastro">Criar uma conta</Link><Link className={footerLinkClass} href="/painel/login">Entrar no painel</Link><a className={footerLinkClass} href="mailto:contato@folhaagenda.com.br?subject=Ajuda%20FolhaAgenda">Falar com a equipe</a></div></div>
            <div><h2 className="text-xs font-extrabold uppercase tracking-[.12em] text-white">Legal</h2><div className={groupClass}><Link className={footerLinkClass} href="/legal?origem=negocios">Termos de uso</Link><Link className={footerLinkClass} href="/cookies?origem=negocios">Privacidade e cookies</Link><CookiePreferencesButton className={`${footerLinkClass} text-left`} /></div></div>
          </>}
        </div>

        <div className="mt-10 flex flex-col gap-3 border-t border-white/15 pt-5 text-[10px] leading-5 text-white/50 sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} FolhaAgenda. Todos os direitos reservados.</span>
          {!club && <Link href="/sobre" className="inline-flex items-center gap-1 transition hover:text-white">Sobre o FolhaAgenda <ArrowUpRight className="h-3 w-3" /></Link>}
          {club && <span>Portal para clientes de clubes FolhaAgenda.</span>}
        </div>
      </div>
    </footer>
  );
}
