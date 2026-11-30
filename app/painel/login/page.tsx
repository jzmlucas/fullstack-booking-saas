"use client";

import {
  ArrowRight,
  CirclePlay,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import styles from "./login.module.css";
import { COOKIE_CONSENT_EVENT, hasFunctionalStorageConsent, saveCookieConsent } from "@/lib/cookie-consent";

async function readLoginResponse(res: Response): Promise<any> {
  const contentType = res.headers.get("content-type") || "";
  if (contentType.toLowerCase().includes("application/json")) {
    try {
      return await res.json();
    } catch {
      return { error: "Não foi possível entrar agora. Tente novamente em instantes." };
    }
  }
  return { error: "Não foi possível entrar agora. Tente novamente em instantes." };
}

const LOGIN_EMAIL_KEY = "folhaagenda:login-email";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [unverifiedEmail, setUnverifiedEmail] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    // A sessão pode continuar válida mesmo quando o usuário abre diretamente
    // a URL de login. Evita pedir credenciais novamente nesse caso.
    fetch("/api/painel/auth", {
      cache: "no-store",
      credentials: "include",
      signal: controller.signal,
      headers: { Accept: "application/json" },
    })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (active && data.authenticated === true) {
          router.replace("/painel");
        }
      })
      .catch(() => {
        // Falha de rede não impede o login manual.
      });

    const searchParams = new URLSearchParams(window.location.search);
    const verifiedEmail = searchParams.get("email");
    if (verifiedEmail) setEmail(verifiedEmail);
    if (searchParams.get("verified") === "1") setInfo("E-mail confirmado. Entre para acessar seu painel.");
    try {
      const rememberedEmail = hasFunctionalStorageConsent() ? window.localStorage.getItem(LOGIN_EMAIL_KEY) : null;
      if (rememberedEmail && !verifiedEmail) {
        setEmail(rememberedEmail);
        setRemember(true);
      }
    } catch {
      // O login continua funcionando mesmo quando o navegador bloqueia o armazenamento local.
    }
    const syncStorageChoice = () => {
      if (!hasFunctionalStorageConsent()) {
        setRemember(false);
        try { window.localStorage.removeItem(LOGIN_EMAIL_KEY); } catch {}
      }
    };
    window.addEventListener(COOKIE_CONSENT_EVENT, syncStorageChoice);
    return () => {
      active = false;
      controller.abort();
      window.removeEventListener(COOKIE_CONSENT_EVENT, syncStorageChoice);
    };
  }, [router]);

  const startEphemeralDemo = async () => {
    setError("");
    setInfo("");
    setUnverifiedEmail("");
    setLoading(true);
    try {
      const res = await fetch("/api/painel/demo/start", { method: "POST" });
      const data = await readLoginResponse(res);
      if (!res.ok) throw new Error(data.error || "Não foi possível criar a demonstração");
      setInfo("Sua demonstração foi criada. Redirecionando...");
      router.push(data.redirectUrl || "/painel");
      router.refresh();
    } catch (err: any) {
      setError(err.message || "Falha ao iniciar a demonstração");
    } finally {
      setLoading(false);
    }
  };

  const doLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setInfo("");
    const nextFieldErrors: typeof fieldErrors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) nextFieldErrors.email = "Digite um e-mail válido.";
    if (!password) nextFieldErrors.password = "Digite sua senha.";
    setFieldErrors(nextFieldErrors);
    if (Object.keys(nextFieldErrors).length) return;
    setLoading(true);
    try {
      const res = await fetch("/api/painel/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, remember }),
      });
      const data = await readLoginResponse(res);
      if (!res.ok) {
        if (data.code === "EMAIL_NOT_VERIFIED") {
          setUnverifiedEmail(data.email || email);
          setInfo("Seu e-mail ainda não foi confirmado. Você pode reenviar o link de confirmação.");
        }
        throw new Error(data.error || "E-mail ou senha incorretos");
      }
      try {
        if (remember && hasFunctionalStorageConsent()) window.localStorage.setItem(LOGIN_EMAIL_KEY, email);
        else window.localStorage.removeItem(LOGIN_EMAIL_KEY);
      } catch {
        // A sessão do servidor não depende do armazenamento local.
      }
      router.push(data.redirectUrl || "/painel");
      router.refresh();
    } catch (err: any) {
      setError(err?.message || "Não foi possível entrar. Verifique sua conexão e tente novamente.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className={styles.page}>
      <div className={styles.frame}>
        <section className={styles.formPanel} aria-labelledby="login-title">
          <div className={styles.formCard}>
            <div className={styles.authHeader}>
              <Link href="/" className={styles.brand} aria-label="FolhaAgenda — início">
                <Image src="/brand/leaf-logo.svg" alt="" aria-hidden="true" width={48} height={48} className={styles.brandIcon} />
                <span>Folha<span>Agenda</span></span>
              </Link>
              <Link href="/cadastro" className={styles.authLink}>Criar conta<ArrowRight aria-hidden="true" /></Link>
            </div>
            <header className={styles.heading}>
              <h1 id="login-title">Acesse seu painel</h1>
              <p>Organize seus agendamentos e acompanhe seu negócio em um só lugar.</p>
            </header>

            {error && <div className={styles.alertError} role="alert">{error}</div>}
            {info && <div className={styles.alertInfo} role="status">{info}</div>}

            <form onSubmit={doLogin} noValidate className={styles.form}>
              <div className={styles.field}>
                <label htmlFor="login-email">E-mail</label>
                <div className={styles.inputWrap}>
                  <Mail aria-hidden="true" className={styles.fieldIcon} />
                  <input id="login-email" name="email" type="email" value={email} onChange={(e) => { setEmail(e.target.value); setFieldErrors((current) => ({ ...current, email: undefined })); }} placeholder="voce@seunegocio.com" autoComplete="email" inputMode="email" required aria-invalid={Boolean(fieldErrors.email)} aria-describedby={fieldErrors.email ? "login-email-error" : undefined} className={`${styles.input} ${fieldErrors.email ? styles.inputError : ""}`} />
                </div>
                {fieldErrors.email && <p id="login-email-error" className={styles.fieldError}>{fieldErrors.email}</p>}
              </div>

              <div className={styles.field}>
                <label htmlFor="login-password">Senha</label>
                <div className={styles.inputWrap}>
                  <LockKeyhole aria-hidden="true" className={styles.fieldIcon} />
                  <input id="login-password" name="password" type={showPassword ? "text" : "password"} value={password} onChange={(e) => { setPassword(e.target.value); setFieldErrors((current) => ({ ...current, password: undefined })); }} placeholder="Digite sua senha" autoComplete="current-password" required aria-invalid={Boolean(fieldErrors.password)} aria-describedby={fieldErrors.password ? "login-password-error" : undefined} className={`${styles.input} ${styles.passwordInput} ${fieldErrors.password ? styles.inputError : ""}`} />
                  <button type="button" onClick={() => setShowPassword((value) => !value)} className={styles.passwordToggle} aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}>
                    {showPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                  </button>
                </div>
                {fieldErrors.password && <p id="login-password-error" className={styles.fieldError}>{fieldErrors.password}</p>}
                <div className={styles.forgotRow}><Link href="/esqueci-senha">Esqueceu sua senha?</Link></div>
              </div>

              <label className="-mt-2 flex cursor-pointer items-start gap-2.5 text-sm text-muted">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setRemember(checked);
                    if (checked && !hasFunctionalStorageConsent()) saveCookieConsent("custom", true);
                    if (!checked) { try { window.localStorage.removeItem(LOGIN_EMAIL_KEY); } catch {} }
                  }}
                  className="mt-0.5 h-4 w-4 accent-[#087F66]"
                />
                <span>Manter minha sessão e lembrar meu e-mail <span className="block text-xs leading-5">A sessão pode durar até 30 dias. Seu e-mail será salvo neste navegador enquanto as preferências funcionais estiverem ativadas.</span></span>
              </label>

              {unverifiedEmail && <Link href={`/verificar-email?email=${encodeURIComponent(unverifiedEmail)}`} className={styles.verifyLink}>Reenviar confirmação de e-mail</Link>}

              <button type="submit" disabled={loading} className={styles.submitButton}>
                {loading ? <><span aria-hidden="true" className={styles.spinner} />Entrando…</> : <>Entrar no painel<ArrowRight aria-hidden="true" /></>}
              </button>
            </form>

            <div className={styles.secondaryActions}>
              <button type="button" disabled={loading} onClick={startEphemeralDemo} className={styles.secondaryButton}>
                <CirclePlay aria-hidden="true" />
                <span>{loading ? "Preparando…" : "Testar demonstração"}</span>
              </button>
            </div>
            <p className={styles.legal}>Ao continuar, você concorda com nossos <Link href="/legal?origem=negocios#termos">Termos de Uso</Link> e confirma que leu a <Link href="/legal?origem=negocios#privacidade">Política de Privacidade</Link>.</p>
            <p className={styles.returnLink}><Link href="/">Voltar ao site</Link></p>
          </div>
        </section>
      </div>
    </main>
  );
}
