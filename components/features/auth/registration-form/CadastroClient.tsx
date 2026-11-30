"use client";

import { TurnstileChallenge } from "@/components/features/auth/turnstile-challenge";
import {
  isValidCpfCnpj,
  normalizeCpfCnpj,
} from "@/lib/document";
import {
  PLAN_LIMITS,
  PLAN_ORDER,
  TenantPlan,
  isTenantPlan,
} from "@/lib/types";
import { isValidSlug } from "@/lib/utils";
import {
  createSlugFromName,
  isValidBrazilianPhone,
  isValidEmail,
  maskDocument,
  maskPhone,
  normalizeEmail,
  normalizePhone,
  passwordStrength,
  sanitizeSlug,
} from "./utils";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Loader2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
} from "react";

/**
 * ============================================================================
 * CONFIGURAÇÃO
 * ============================================================================
 */

const inputClass =
  "h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-ink placeholder:text-slate-500 outline-none transition hover:border-slate-400 focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-ink/25 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-70";

const TERMS_VERSION = "2026.10.1";
const PRIVACY_VERSION = "2026.10.1";

type Step = 1 | 2 | 3;

type FieldError = Record<string, string>;
type IdentityCheckStatus = "idle" | "checking" | "available" | "taken";

type CadastroResponse = {
  error?: string;
  code?: string;
  message?: string;
  redirectUrl?: string;
  emailSent?: boolean;
};

type SlugResponse = {
  available?: boolean;
};

/**
 * ============================================================================
 * COMPONENT
 * ============================================================================
 */

export default function CadastroClient({
  turnstileSiteKey,
}: {
  /** Lida no servidor em runtime (não depende do build do Docker). */
  turnstileSiteKey: string;
}) {
  const router = useRouter();

  /**
   * Elemento que receberá foco quando houver erro geral.
   */
  const firstErrorRef =
    useRef<HTMLDivElement | null>(null);

  /**
   * AbortController da consulta de slug.
   *
   * Evita respostas antigas sobrescrevendo as novas.
   */
  const slugAbortRef =
    useRef<AbortController | null>(null);

  /**
   * Identificador da última consulta de slug.
   */
  const slugRequestIdRef =
    useRef(0);

  /** Para de sincronizar o slug quando a pessoa o edita manualmente. */
  const slugManuallyEditedRef =
    useRef(false);

  const [step, setStep] =
    useState<Step>(1);

  const [loading, setLoading] =
    useState(false);

  const [error, setError] =
    useState("");

  const [info, setInfo] =
    useState("");

  const [showPassword, setShowPassword] =
    useState(false);

  /**
   * O token do Turnstile é de uso único. Depois de uma tentativa recusada,
   * incrementamos este contador para remontar o widget e gerar um token novo;
   * sem isso o usuário ficaria preso (botão desabilitado, widget já "verde").
   */
  const [turnstileAttempt, setTurnstileAttempt] =
    useState(0);

  const [slugStatus, setSlugStatus] =
    useState<
      "idle" |
      "checking" |
      "available" |
      "taken" |
      "error"
    >("idle");

  const [identityStatus, setIdentityStatus] = useState<Record<"email" | "document" | "phone", IdentityCheckStatus>>({
    email: "idle",
    document: "idle",
    phone: "idle",
  });

  const [fieldError, setFieldError] =
    useState<FieldError>({});

  const [formData, setFormData] =
    useState({
      name: "",
      slug: "",
      ownerName: "",
      email: "",
      password: "",
      phone: "",
      document: "",
      plan:
        "profissional" as TenantPlan,
      billingCycle: "annual" as "monthly" | "annual",
      legalAccepted: false,
      turnstileToken: "",
    });

  /**
   * ==========================================================================
   * PLANO VIA QUERY STRING
   * ==========================================================================
   */

  useEffect(() => {
    const chosen =
      new URLSearchParams(
        window.location.search,
      ).get("plano");

    if (!isTenantPlan(chosen)) {
      const cycle = new URLSearchParams(window.location.search).get("ciclo");
      if (cycle === "monthly" || cycle === "annual") setFormData((prev) => ({ ...prev, billingCycle: cycle }));
      return;
    }

    setFormData((prev) => ({
      ...prev,
      plan: chosen,
      billingCycle: new URLSearchParams(window.location.search).get("ciclo") === "monthly" ? "monthly" : "annual",
    }));
  }, []);

  /**
   * ==========================================================================
   * CONSULTA DE SLUG
   * ==========================================================================
   */

  useEffect(() => {
    /**
     * Na etapa 3 o slug já foi confirmado na etapa 2. Não resetamos o status
     * ao avançar; antes ele voltava para "idle" e o envio final falhava com
     * "Confirme a disponibilidade do endereço" (erro invisível na etapa 3).
     */
    if (step === 3) {
      return;
    }

    if (
      step !== 2 ||
      formData.slug.length < 3
    ) {
      slugAbortRef.current?.abort();
      slugAbortRef.current = null;
      setSlugStatus("idle");
      return;
    }

    const parsed =
      isValidSlug(formData.slug);

    if (!parsed.valid) {
      slugAbortRef.current?.abort();
      slugAbortRef.current = null;
      setSlugStatus("taken");
      return;
    }

    setSlugStatus("checking");

    const requestId =
      ++slugRequestIdRef.current;

    const controller =
      new AbortController();

    slugAbortRef.current?.abort();
    slugAbortRef.current =
      controller;

    const timer =
      window.setTimeout(
        async () => {
          try {
            const response =
              await fetch(
                `/api/cadastro/slug?slug=${encodeURIComponent(
                  formData.slug,
                )}`,
                {
                  method: "GET",
                  cache: "no-store",
                  signal:
                    controller.signal,
                  headers: {
                    Accept:
                      "application/json",
                  },
                },
              );

            if (
              !response.ok
            ) {
              throw new Error(
                `Slug check failed: ${response.status}`,
              );
            }

            const data =
              (await response.json()) as SlugResponse;

            /**
             * Ignora resposta antiga.
             */
            if (
              requestId !==
              slugRequestIdRef.current
            ) {
              return;
            }

            if (
              controller.signal.aborted
            ) {
              return;
            }

            setSlugStatus(
              data.available === true
                ? "available"
                : "taken",
            );
          } catch (err) {
            if (
              controller.signal.aborted
            ) {
              return;
            }

            console.error(
              "[Cadastro] Erro verificando slug:",
              err,
            );

            setSlugStatus("error");
          }
        },
        350,
      );

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    formData.slug,
    step,
  ]);

  useEffect(() => {
    if (step !== 1 && step !== 2) return;
    const checks = [
      { kind: "email" as const, value: normalizeEmail(formData.email), valid: isValidEmail(normalizeEmail(formData.email)) },
      { kind: "document" as const, value: normalizeCpfCnpj(formData.document), valid: isValidCpfCnpj(formData.document) },
      { kind: "phone" as const, value: formData.phone, valid: formData.phone.replace(/\D/g, "").length >= 10 },
    ];
    const controllers: AbortController[] = [];
    const timers = checks.map(({ kind, value, valid }) => {
      if (!valid) {
        setIdentityStatus((prev) => ({ ...prev, [kind]: "idle" }));
        return undefined;
      }
      setIdentityStatus((prev) => ({ ...prev, [kind]: "checking" }));
      const controller = new AbortController();
      controllers.push(controller);
      return window.setTimeout(async () => {
        try {
          const response = await fetch(`/api/cadastro/check?kind=${kind}&value=${encodeURIComponent(value)}`, { cache: "no-store", signal: controller.signal, headers: { Accept: "application/json" } });
          const data = (await response.json()) as { available?: boolean };
          if (!controller.signal.aborted) setIdentityStatus((prev) => ({ ...prev, [kind]: data.available === true ? "available" : "taken" }));
        } catch {
          if (!controller.signal.aborted) setIdentityStatus((prev) => ({ ...prev, [kind]: "idle" }));
        }
      }, 450);
    });
    return () => {
      timers.forEach((timer) => { if (timer) window.clearTimeout(timer); });
      controllers.forEach((controller) => controller.abort());
    };
  }, [formData.email, formData.document, formData.phone, step]);

  /**
   * ==========================================================================
   * FOCO EM ERRO
   * ==========================================================================
   */

  useEffect(() => {
    if (!error) {
      return;
    }

    const id =
      window.setTimeout(() => {
        firstErrorRef.current?.focus();
      }, 50);

    return () => {
      window.clearTimeout(id);
    };
  }, [error]);

  /**
   * ==========================================================================
   * CAMPOS
   * ==========================================================================
   */

  const clearFieldError = (
    field: string,
  ) => {
    setFieldError((prev) => {
      if (!prev[field]) {
        return prev;
      }

      const next = {
        ...prev,
      };

      delete next[field];

      return next;
    });
  };

  const setField = <
    K extends keyof typeof formData,
  >(
    field: K,
    value: (typeof formData)[K],
  ) => {
    setFormData((prev) => ({
      ...prev,
      [field]: value,
    }));

    clearFieldError(
      String(field),
    );

    setError("");
  };

  /**
   * ==========================================================================
   * NOME -> SLUG
   * ==========================================================================
   */

  const handleNameChange = (
    value: string,
  ) => {
    setFormData((prev) => ({
      ...prev,
      name: value,
      slug: slugManuallyEditedRef.current
        ? prev.slug
        : createSlugFromName(value),
    }));

    clearFieldError("name");
    setError("");
  };

  /**
   * ==========================================================================
   * ETAPA 1 -> ETAPA 2
   * ==========================================================================
   */

  const continueToBusiness = () => {
    setError("");
    setInfo("");

    const errors: FieldError = {};

    const email =
      normalizeEmail(
        formData.email,
      );

    if (!email) {
      errors.email =
        "Informe seu e-mail.";
    } else if (
      !isValidEmail(email)
    ) {
      errors.email =
        "Informe um e-mail válido.";
    } else if (identityStatus.email === "taken") {
      errors.email = "Este e-mail já está cadastrado. Entre na sua conta para continuar.";
    }

    if (
      !formData.document ||
      !isValidCpfCnpj(
        formData.document,
      )
    ) {
      errors.document =
        "Informe um CPF ou CNPJ válido.";
    } else if (identityStatus.document === "taken") {
      errors.document = "Este CPF ou CNPJ já está cadastrado. Entre na sua conta para continuar.";
    }

    if (
      !formData.password ||
      formData.password.length < 12
    ) {
      errors.password =
        "Use pelo menos 12 caracteres.";
    } else if (
      passwordStrength(
        formData.password,
      ) < 5
    ) {
      errors.password =
        "Use maiúscula, minúscula, número e símbolo.";
    }

    setFieldError(errors);

    if (
      Object.keys(errors)
        .length > 0
    ) {
      setError(
        "Revise os dados destacados antes de continuar.",
      );

      return;
    }

    /**
     * Normalizamos o e-mail antes de continuar.
     */
    setFormData((prev) => ({
      ...prev,
      email,
      document: maskDocument(
        prev.document,
      ),
    }));

    setStep(2);
  };

  /**
   * ==========================================================================
   * ETAPA 2 -> ETAPA 3
   * ==========================================================================
   */

  const continueToReview = (
    event: React.FormEvent,
  ) => {
    event.preventDefault();

    if (loading) {
      return;
    }

    setError("");
    setInfo("");

    const errors: FieldError = {};

    const slugCheck =
      isValidSlug(
        formData.slug,
      );

    if (
      !formData.name.trim()
    ) {
      errors.name =
        "Informe o nome do negócio.";
    }

    if (!slugCheck.valid) {
      errors.slug =
        slugCheck.error ||
        "Endereço inválido.";
    } else if (
      slugStatus !== "available"
    ) {
      errors.slug =
        slugStatus === "checking"
          ? "Aguarde a confirmação de disponibilidade do endereço."
          : "Confirme a disponibilidade do endereço antes de continuar.";
    }

    if (
      !formData.ownerName.trim()
    ) {
      errors.ownerName =
        "Informe seu nome.";
    }

    if (
      !formData.document ||
      !isValidCpfCnpj(
        formData.document,
      )
    ) {
      errors.document =
        "Informe um CPF ou CNPJ válido.";
    }

    if (
      !isValidBrazilianPhone(
        formData.phone,
      )
    ) {
      errors.phone =
        "Informe um WhatsApp brasileiro válido.";
    } else if (identityStatus.phone === "taken") {
      errors.phone = "Este WhatsApp já está cadastrado para um proprietário. Entre na sua conta para continuar.";
    }

    if (
      !formData.legalAccepted
    ) {
      errors.legalAccepted =
        "Aceite os documentos legais.";
    }

    setFieldError(errors);

    if (
      Object.keys(errors)
        .length > 0
    ) {
      setError(
        "Revise os campos antes de continuar.",
      );

      return;
    }

    /**
     * Segurança:
     *
     * Um token Turnstile não deve ser carregado de uma etapa anterior.
     *
     * O Turnstile só aparece na etapa 3, então garantimos que não haja
     * token residual de uma tentativa anterior.
     */
    setFormData((prev) => ({
      ...prev,
      turnstileToken: "",
    }));

    setStep(3);
  };

  /**
   * ==========================================================================
   * SUBMIT FINAL
   * ==========================================================================
   */

  const handleSubmit = async (
    event: React.FormEvent,
  ) => {
    event.preventDefault();

    /**
     * Proteção contra duplo submit.
     */
    if (loading) {
      return;
    }

    setError("");
    setInfo("");

    const errors: FieldError = {};

    const email =
      normalizeEmail(
        formData.email,
      );

    const document =
      normalizeCpfCnpj(
        formData.document,
      );

    const phone =
      normalizePhone(
        formData.phone,
      );

    const slug =
      sanitizeSlug(
        formData.slug,
      );

    const name =
      formData.name.trim();

    const ownerName =
      formData.ownerName.trim();

    const slugCheck =
      isValidSlug(slug);

    /**
     * ------------------------------------------------------------------------
     * Validação final
     * ------------------------------------------------------------------------
     *
     * Nunca confiamos somente nas validações das etapas anteriores.
     */

    if (!isValidEmail(email)) {
      errors.email =
        "Informe um e-mail válido.";
    }

    if (
      !document ||
      !isValidCpfCnpj(
        document,
      )
    ) {
      errors.document =
        "Informe um CPF ou CNPJ válido.";
    }

    if (
      !formData.password ||
      formData.password.length < 12
    ) {
      errors.password =
        "Use pelo menos 12 caracteres.";
    } else if (
      passwordStrength(
        formData.password,
      ) < 5
    ) {
      errors.password =
        "Use maiúscula, minúscula, número e símbolo.";
    }

    if (!name) {
      errors.name =
        "Informe o nome do negócio.";
    }

    if (!slugCheck.valid) {
      errors.slug =
        slugCheck.error ||
        "Endereço inválido.";
    } else if (
      slugStatus === "taken"
    ) {
      // A disponibilidade definitiva é garantida pelo servidor (UNIQUE + lock).
      errors.slug =
        "Este endereço não está disponível. Volte e escolha outro.";
    }

    if (!ownerName) {
      errors.ownerName =
        "Informe seu nome.";
    }

    if (
      !isValidBrazilianPhone(
        phone,
      )
    ) {
      errors.phone =
        "Informe um WhatsApp brasileiro válido.";
    }

    if (
      !formData.legalAccepted
    ) {
      errors.legalAccepted =
        "Aceite os Termos de Uso e a Política de Privacidade.";
    }

    /**
     * Se o Turnstile estiver habilitado no frontend,
     * o token é obrigatório.
     */
    if (
      turnstileSiteKey &&
      !formData.turnstileToken.trim()
    ) {
      errors.turnstile =
        "Confirme a verificação antiabuso.";
    }

    setFieldError(errors);

    if (
      Object.keys(errors)
        .length > 0
    ) {
      setError(
        "Revise os dados destacados antes de criar sua conta.",
      );

      return;
    }

    setLoading(true);

    try {
      /**
       * Payload explícito.
       *
       * Evita mandar campos acidentais do estado para a API.
       */
      const payload = {
        name,
        slug,
        ownerName,
        email,
        password:
          formData.password,
        phone,
        document,
        plan:
          formData.plan,
        billingCycle: formData.billingCycle,
        legalAccepted:
          formData.legalAccepted,
        turnstileToken:
          formData.turnstileToken.trim(),
        termsVersion:
          TERMS_VERSION,
        privacyVersion:
          PRIVACY_VERSION,
      };

      const response =
        await fetch(
          "/api/cadastro",
          {
            method: "POST",

            headers: {
              "Content-Type":
                "application/json",

              Accept:
                "application/json",
            },

            /**
             * Não queremos que uma resposta de cadastro seja cacheada.
             */
            cache: "no-store",

            body: JSON.stringify(
              payload,
            ),
          },
        );

      /**
       * ----------------------------------------------------------------------
       * Tenta interpretar JSON sem quebrar caso o servidor devolva HTML/texto
       * ----------------------------------------------------------------------
       */

      let data: CadastroResponse =
        {};

      const contentType =
        response.headers.get(
          "content-type",
        ) || "";

      if (
        contentType.includes(
          "application/json",
        )
      ) {
        try {
          data =
            (await response.json()) as CadastroResponse;
        } catch {
          data = {};
        }
      } else {
        /**
         * Pode acontecer em proxy/CDN/WAF.
         */
        const text =
          await response.text();

        if (text) {
          data = {
            error: text,
          };
        }
      }

      /**
       * ----------------------------------------------------------------------
       * RATE LIMIT
       * ----------------------------------------------------------------------
       */

      if (
        response.status === 429 &&
        data.code !== "CAPTCHA_REQUIRED"
      ) {
        const retryAfter =
          response.headers.get(
            "Retry-After",
          );

        const seconds =
          retryAfter &&
          /^\d+$/.test(
            retryAfter,
          )
            ? Number(
                retryAfter,
              )
            : null;

        setError(
          seconds
            ? `Muitas tentativas. Aguarde ${seconds} segundos e tente novamente.`
            : "Muitas tentativas. Aguarde alguns minutos e tente novamente.",
        );

        return;
      }

      /**
       * ----------------------------------------------------------------------
       * ERRO DE VALIDAÇÃO / NEGÓCIO
       * ----------------------------------------------------------------------
       */

      if (!response.ok) {
        const message =
          data.error ||
          data.message ||
          "Não foi possível criar sua conta.";

        /**
         * Erros relacionados ao slug/e-mail.
         *
         * Não revelamos ao usuário mais informação do que o necessário.
         */
        if (
          /slug|endereço|email|e-mail|dados/i.test(
            message,
          )
        ) {
          setFieldError(
            (prev) => ({
              ...prev,
              slug:
                "E-mail ou endereço da agenda já pode estar em uso. Confira os dados e tente novamente.",
            }),
          );
        }

        /**
         * Erros de Turnstile.
         *
         * O token é single-use/temporário.
         * Limpamos o estado para obrigar uma nova validação.
         */
        if (
          data.code === "CAPTCHA_REQUIRED" ||
          /captcha|turnstile|antiabuso|verifica/i.test(
            message,
          )
        ) {
          setTurnstileAttempt((n) => n + 1);

          setFormData(
            (prev) => ({
              ...prev,
              turnstileToken:
                "",
            }),
          );

          setFieldError(
            (prev) => ({
              ...prev,
              turnstile:
                "A verificação de segurança expirou ou não foi validada. Faça a verificação novamente.",
            }),
          );
        }

        throw new Error(
          message,
        );
      }

      /**
       * ----------------------------------------------------------------------
       * SUCESSO
       * ----------------------------------------------------------------------
       */

      if (
        !data.redirectUrl
      ) {
        /**
         * Não tratamos uma resposta 200 sem redirect como sucesso silencioso.
         */
        throw new Error(
          "A conta foi processada, mas o endereço de redirecionamento não foi informado. Tente acessar o painel.",
        );
      }

      if (
        data.emailSent === false
      ) {
        setInfo(
          "Sua conta foi criada, mas o envio do e-mail não foi concluído. Na próxima tela você poderá tentar novamente.",
        );
      }

      /**
       * Navegação somente depois de receber uma resposta de sucesso.
       */
      router.push(
        data.redirectUrl,
      );
    } catch (err: unknown) {
      /**
       * Abort/erro de rede.
       */
      if (
        err instanceof
        DOMException &&
        err.name === "AbortError"
      ) {
        setError(
          "A requisição foi interrompida. Tente novamente.",
        );

        return;
      }

      if (
        err instanceof Error
      ) {
        setError(
          err.message ||
            "Não foi possível criar sua conta.",
        );
      } else {
        setError(
          "Não foi possível criar sua conta.",
        );
      }
    } finally {
      setLoading(false);
    }
  };

  /**
   * ==========================================================================
   * SENHA
   * ==========================================================================
   */

  const strength =
    passwordStrength(
      formData.password,
    );

  /**
   * ==========================================================================
   * RENDER
   * ==========================================================================
   */

  return (
    <main className="min-h-[100svh] bg-panel-ground px-4 py-6 sm:px-6 sm:py-10">
      <div className="mx-auto flex min-h-[calc(100svh-3rem)] w-full max-w-[480px] flex-col justify-center sm:min-h-[calc(100svh-5rem)]">
        <section className="w-full rounded-3xl border border-white/60 bg-white p-6 shadow-[0_24px_80px_-24px_rgba(0,65,52,0.35)] sm:p-10">
          <div className="mb-8 flex items-center justify-between gap-3">
            <Link href="/" className="inline-flex items-center gap-2.5" aria-label="FolhaAgenda — início">
              <img src="/brand/leaf-logo.svg" alt="" aria-hidden="true" className="h-8 w-8 object-contain sm:h-10 sm:w-10" />
              <span className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">Folha<span className="text-brand">Agenda</span></span>
            </Link>
            <Link href="/painel/login" className="inline-flex min-h-10 items-center gap-1 rounded-lg px-1 text-xs font-bold text-muted transition hover:text-ink">
              Já tenho uma conta
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

              <div>
                <h2 className="mt-0 text-[28px] font-extrabold tracking-tight text-ink sm:text-[32px]">
                  {step === 1
                    ? "Crie o acesso do seu negócio"
                    : step === 2
                      ? "Dados do negócio"
                      : "Revise os dados"}
                </h2>

                {step === 2 && (
                  <p className="mt-2 text-sm leading-6 text-muted">
                    Defina o nome e o link público da sua agenda.
                  </p>
                )}
              </div>

              <ol className="mt-5 grid grid-cols-3 gap-2" aria-label="Etapas do cadastro">
                {([
                  [1, "Acesso"],
                  [2, "Negócio"],
                  [3, "Revisão"],
                ] as const).map(([number, label]) => {
                  const current = step === number;
                  const complete = step > number;
                  return (
                    <li key={number} className="min-w-0">
                      <div
                        className={`flex items-center gap-2 text-xs font-bold ${current ? "text-brand-ink" : complete ? "text-ink" : "text-slate-400"}`}
                        aria-current={current ? "step" : undefined}
                      >
                        <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border text-[11px] ${complete ? "border-brand bg-brand text-white" : current ? "border-brand-ink bg-brand-soft text-brand-ink" : "border-slate-200 bg-slate-50"}`}>
                          {complete ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : number}
                        </span>
                        <span className="truncate">{label}</span>
                      </div>
                    </li>
                  );
                })}
              </ol>

              {info && (
                <div
                  className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-sm font-semibold leading-5 text-emerald-800"
                  role="status"
                >
                  {info}
                </div>
              )}

              {error && (
                <div
                  ref={
                    firstErrorRef
                  }
                  tabIndex={-1}
                  className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm font-semibold leading-5 text-red-700 outline-none"
                  role="alert"
                >
                  {error}

                  {step === 3 &&
                    Object.values(fieldError).length > 0 && (
                      <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs font-semibold">
                        {Object.values(fieldError).map(
                          (message) => (
                            <li key={message}>
                              {message}
                            </li>
                          ),
                        )}
                      </ul>
                    )}
                </div>
              )}

              {/* ================================================================= */}
              {/* ETAPA 1                                                         */}
              {/* ================================================================= */}

              {step === 1 ? (
                <div className="mt-7 space-y-5">
                  <fieldset>
                    <legend className="mb-2 block text-sm font-bold text-ink">
                      Plano
                    </legend>

                    <div
                      className="grid gap-2 sm:grid-cols-3"
                      role="radiogroup"
                      aria-label="Escolha seu plano"
                    >
                      {PLAN_ORDER.map(
                        (id) => {
                          const plan =
                            PLAN_LIMITS[
                              id
                            ];

                          const selected =
                            formData.plan ===
                            id;

                          return (
                            <label
                              key={id}
                              className={`relative cursor-pointer rounded-xl border p-3 text-left transition ${
                                selected
                                  ? "border-brand bg-brand-soft"
                                  : "border-slate-300 bg-white hover:border-slate-400"
                              } ${
                                loading
                                  ? "pointer-events-none opacity-60"
                                  : ""
                              }`}
                            >
                              <input
                                type="radio"
                                name="plan"
                                value={id}
                                checked={
                                  selected
                                }
                                disabled={
                                  loading
                                }
                                onChange={() =>
                                  setField(
                                    "plan",
                                    id,
                                  )
                                }
                                className="sr-only"
                              />

                              <span className="block text-sm font-extrabold text-ink">
                                {
                                  plan.name
                                }
                              </span>

                              <span className="mt-1 block text-[11px] leading-snug text-slate-600">
                                <strong>
                                  {plan.maxProfessionals ===
                                  1
                                    ? "1 profissional"
                                    : `Até ${plan.maxProfessionals} profissionais`}
                                </strong>{" "}
                                ·{" "}
                                {plan.monthlyWhatsAppQuota.toLocaleString(
                                  "pt-BR",
                                )}{" "}
                                msgs WhatsApp
                              </span>
                            </label>
                          );
                        },
                      )}
                    </div>

                    <p className="mt-2 text-xs text-slate-600">
                      14 dias para testar. Só continue se fizer sentido. Sem cartão.
                    </p>
                    <p className="mt-2 text-xs leading-5 text-slate-600">
                      Durante o teste: até 100 mensagens de WhatsApp. Ao fim, a agenda pública para de aceitar agendamentos sem um plano; o painel continua acessível.
                    </p>
                  </fieldset>

                  <div>
                    <label
                      htmlFor="email"
                      className="mb-2 block text-sm font-bold text-ink"
                    >
                      E-mail de acesso
                    </label>

                    <input
                      id="email"
                      type="email"
                      required
                      value={
                        formData.email
                      }
                      onChange={(event) =>
                        setField(
                          "email",
                          event.target
                            .value,
                        )
                      }
                      placeholder="voce@seunegocio.com"
                      autoComplete="email"
                      inputMode="email"
                      maxLength={254}
                      className={
                        inputClass
                      }
                      aria-invalid={Boolean(
                        fieldError.email,
                      )}
                      aria-describedby={
                        fieldError.email
                          ? "email-error"
                          : undefined
                      }
                    />

                    {identityStatus.email !== "idle" && identityStatus.email !== "available" && !fieldError.email && (
                      <p className={`mt-1.5 text-xs font-semibold ${identityStatus.email === "taken" ? "text-red-600" : "text-brand-ink"}`} aria-live="polite">
                        {identityStatus.email === "checking" ? "Verificando e-mail…" : "E-mail já cadastrado."}
                      </p>
                    )}

                    {fieldError.email && (
                      <p
                        id="email-error"
                        className="mt-1.5 text-xs font-semibold text-red-600"
                      >
                        {
                          fieldError.email
                        }
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="document"
                      className="mb-2 block text-sm font-bold text-ink"
                    >
                      CPF ou CNPJ
                    </label>

                    <input
                      id="document"
                      type="text"
                      required
                      value={
                        formData.document
                      }
                      onChange={(
                        event,
                      ) =>
                        setField(
                          "document",
                          maskDocument(
                            event.target
                              .value,
                          ),
                        )
                      }
                      placeholder="000.000.000-00 ou 00.000.000/0000-00"
                      autoComplete="off"
                      inputMode="numeric"
                      maxLength={18}
                      className={
                        inputClass
                      }
                      aria-invalid={Boolean(
                        fieldError.document,
                      )}
                    />

                    {identityStatus.document !== "idle" && identityStatus.document !== "available" && !fieldError.document && (
                      <p className={`mt-1.5 text-xs font-semibold ${identityStatus.document === "taken" ? "text-red-600" : "text-brand-ink"}`} aria-live="polite">
                        {identityStatus.document === "checking" ? "Verificando documento…" : "Documento já cadastrado."}
                      </p>
                    )}

                    {fieldError.document ? (
                      <p className="mt-1.5 text-xs font-semibold text-red-600">
                        {
                          fieldError.document
                        }
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <label
                      htmlFor="password"
                      className="mb-2 block text-sm font-bold text-ink"
                    >
                      Senha
                    </label>

                    <div className="relative">
                      <input
                        id="password"
                        type={
                          showPassword
                            ? "text"
                            : "password"
                        }
                        required
                        minLength={12}
                        value={
                          formData.password
                        }
                        onChange={(
                          event,
                        ) =>
                          setField(
                            "password",
                            event.target
                              .value,
                          )
                        }
                        placeholder="Crie uma senha"
                        autoComplete="new-password"
                        className={`${inputClass} pr-12`}
                        aria-invalid={Boolean(
                          fieldError.password,
                        )}
                        aria-describedby={
                          fieldError.password
                            ? "password-error"
                            : undefined
                        }
                      />

                      <button
                        type="button"
                        disabled={
                          loading
                        }
                        onClick={() =>
                          setShowPassword(
                            (value) =>
                              !value,
                          )
                        }
                        className="absolute right-1 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-ink disabled:pointer-events-none disabled:opacity-50"
                        aria-label={
                          showPassword
                            ? "Ocultar senha"
                            : "Mostrar senha"
                        }
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>

                    <div
                      className="mt-2 flex gap-1"
                      role="meter"
                      aria-label="Força da senha"
                      aria-valuemin={0}
                      aria-valuemax={5}
                      aria-valuenow={strength}
                      aria-valuetext={`${strength} de 5`}
                    >
                      {[0, 1, 2, 3, 4].map(
                        (index) => (
                          <span
                            key={index}
                            className={`h-1.5 flex-1 rounded-full ${
                              index <
                              strength
                                ? "bg-brand"
                                : "bg-slate-200"
                            }`}
                          />
                        ),
                      )}
                    </div>

                    <p className="mt-1.5 text-xs text-slate-600">
                      12+ caracteres, com maiúscula, minúscula, número e símbolo.
                    </p>

                    {fieldError.password && (
                      <p
                        id="password-error"
                        className="mt-1.5 text-xs font-semibold text-red-600"
                      >
                        {
                          fieldError.password
                        }
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={
                      continueToBusiness
                    }
                    className="group flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-brand-dark px-5 text-sm font-extrabold text-white shadow-brand transition hover:bg-[#066b56] focus:outline-none focus:ring-4 focus:ring-brand-ink/30 disabled:pointer-events-none disabled:opacity-60"
                  >
                    Continuar
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </button>
                </div>
              ) : step === 2 ? (
                <form
                  className="mt-7 space-y-5"
                  onSubmit={
                    continueToReview
                  }
                >
                  <div>
                    <label
                      htmlFor="business-name"
                      className="mb-2 block text-sm font-bold text-ink"
                    >
                      Nome do negócio
                    </label>

                    <input
                      id="business-name"
                      type="text"
                      required
                      value={
                        formData.name
                      }
                      onChange={(event) =>
                        handleNameChange(
                          event.target
                            .value,
                        )
                      }
                      autoComplete="organization"
                      maxLength={120}
                      className={
                        inputClass
                      }
                      aria-invalid={Boolean(
                        fieldError.name,
                      )}
                    />

                    {fieldError.name && (
                      <p className="mt-1.5 text-xs font-semibold text-red-600">
                        {
                          fieldError.name
                        }
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="business-slug"
                      className="mb-2 block text-sm font-bold text-ink"
                    >
                      Link da sua agenda
                    </label>

                    <div className="flex min-h-12 overflow-hidden rounded-xl border border-slate-200 bg-white focus-within:border-brand focus-within:ring-4 focus-within:ring-brand/10">
                      <span className="flex items-center border-r border-slate-200 px-4 text-xs font-semibold text-slate-600">
                        folhaagenda.com.br/
                      </span>

                      <input
                        id="business-slug"
                        type="text"
                        required
                        value={
                          formData.slug
                        }
                        onChange={(event) => {
                          slugManuallyEditedRef.current = true;
                          setField(
                            "slug",
                            sanitizeSlug(event.target.value),
                          );
                        }}
                        placeholder="sua-marca"
                        autoComplete="url"
                        maxLength={80}
                        className="min-w-0 flex-1 bg-transparent px-4 py-2.5 text-sm font-bold text-ink outline-none placeholder:text-slate-400"
                        aria-invalid={Boolean(
                          fieldError.slug,
                        )}
                        aria-describedby="slug-status"
                      />
                    </div>

                    <div
                      id="slug-status"
                      className="mt-1.5 min-h-5 text-xs font-semibold"
                    >
                      {slugStatus ===
                        "checking" && (
                        <span className="text-slate-500">
                          Verificando disponibilidade…
                        </span>
                      )}

                      {slugStatus ===
                        "available" && (
                        <span className="text-emerald-700">
                          ✓ Disponível
                        </span>
                      )}

                      {slugStatus ===
                        "taken" && (
                        <span className="text-red-600">
                          ✗ Este endereço já está em uso
                        </span>
                      )}

                      {slugStatus === "error" && <span className="text-amber-700">Não foi possível verificar por falha de conexão. Edite o endereço para tentar novamente.</span>}

                      {slugStatus ===
                        "idle" && (
                        <span className="text-slate-600">
                          Apenas letras minúsculas, números e hífen.
                        </span>
                      )}
                    </div>

                    {fieldError.slug && (
                      <p className="text-xs font-semibold text-red-600">
                        {
                          fieldError.slug
                        }
                      </p>
                    )}
                  </div>

                  <div className="grid gap-5 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="owner-name"
                        className="mb-2 block text-sm font-bold text-ink"
                      >
                        Seu nome
                      </label>

                      <input
                        id="owner-name"
                        type="text"
                        required
                        value={
                          formData.ownerName
                        }
                        onChange={(
                          event,
                        ) =>
                          setField(
                            "ownerName",
                            event.target
                              .value,
                          )
                        }
                        autoComplete="name"
                        maxLength={120}
                        className={
                          inputClass
                        }
                        aria-invalid={Boolean(
                          fieldError.ownerName,
                        )}
                      />

                      {fieldError.ownerName && (
                        <p className="mt-1.5 text-xs font-semibold text-red-600">
                          {
                            fieldError.ownerName
                          }
                        </p>
                      )}
                    </div>

                    <div>
      <label
                        htmlFor="phone"
                        className="mb-2 block text-sm font-bold text-ink"
                      >
                        WhatsApp <span className="font-normal text-muted">(opcional)</span>
                      </label>

                      <input
                        id="phone"
                        type="tel"
                        value={
                          formData.phone
                        }
                        onChange={(
                          event,
                        ) =>
                          setField(
                            "phone",
                            maskPhone(
                              event
                                .target
                                .value,
                            ),
                          )
                        }
                        placeholder="(11) 99999-9999"
                        autoComplete="tel"
                        inputMode="tel"
                        maxLength={20}
                        className={
                          inputClass
                        }
                        aria-invalid={Boolean(
                          fieldError.phone,
                        )}
                      />

                      {identityStatus.phone !== "idle" && identityStatus.phone !== "available" && !fieldError.phone && (
                        <p className={`mt-1.5 text-xs font-semibold ${identityStatus.phone === "taken" ? "text-red-600" : "text-brand-ink"}`} aria-live="polite">
                          {identityStatus.phone === "checking" ? "Verificando WhatsApp…" : "WhatsApp já cadastrado."}
                        </p>
                      )}

                      {fieldError.phone && (
                        <p className="mt-1.5 text-xs font-semibold text-red-600">
                          {
                            fieldError.phone
                          }
                        </p>
                      )}
                    </div>
                  </div>

                  <label
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-xs leading-5 text-slate-700 ${
                      loading
                        ? "pointer-events-none opacity-60"
                        : ""
                    }`}
                  >
                    <input
                      type="checkbox"
                      required
                      checked={
                        formData.legalAccepted
                      }
                      disabled={
                        loading
                      }
                      onChange={(
                        event,
                      ) =>
                        setField(
                          "legalAccepted",
                          event.target
                            .checked,
                        )
                      }
                      className="mt-1 h-4 w-4 accent-brand"
                    />

                    <span>
                      Li e aceito os{" "}
                      <Link
                        href="/legal?origem=negocios#termos"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-extrabold text-brand-ink underline"
                      >
                        Termos de Uso
                      </Link>{" "}
                      e a{" "}
                      <Link
                        href="/legal?origem=negocios#privacidade"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-extrabold text-brand-ink underline"
                      >
                        Política de Privacidade e LGPD
                      </Link>
                      .
                    </span>
                  </label>

                  {fieldError.legalAccepted && (
                    <p className="-mt-3 text-xs font-semibold text-red-600">
                      {
                        fieldError.legalAccepted
                      }
                    </p>
                  )}

                  <div className="grid gap-3 sm:grid-cols-[auto_1fr]">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        setError("");
                        setInfo("");
                        setStep(1);
                      }}
                      className="order-2 inline-flex h-14 items-center justify-center gap-2 rounded-xl border border-slate-200 px-5 text-sm font-extrabold text-slate-700 hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-50 sm:order-1"
                    >
                      <ArrowLeft className="h-4 w-4" />
                      Voltar
                    </button>

                    <button
                      type="submit"
                      disabled={
                        loading ||
                        slugStatus !==
                          "available"
                      }
                      className="group order-1 flex h-14 items-center justify-center gap-2 rounded-xl bg-brand-dark px-5 text-sm font-extrabold text-white shadow-brand transition hover:bg-[#066b56] focus:outline-none focus:ring-4 focus:ring-brand-ink/30 disabled:pointer-events-none disabled:opacity-60 sm:order-2"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="h-5 w-5 animate-spin" />
                          Continuando…
                        </>
                      ) : (
                        <>
                          Revisar cadastro
                          <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                        </>
                      )}
                    </button>
                  </div>

                </form>
              ) : (
                <form
                  className="mt-7 space-y-5"
                  onSubmit={
                    handleSubmit
                  }
                >
                  {/* ========================================================= */}
                  {/* RESUMO                                                     */}
                  {/* ========================================================= */}

                  <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-5">
                    {(
                      [
                        [
                          "Plano escolhido",
                          `${PLAN_LIMITS[formData.plan].name} · R$ ${PLAN_LIMITS[formData.plan].priceMonthly}/mês após a contratação`,
                        ],
                        [
                          "E-mail de acesso",
                          normalizeEmail(
                            formData.email,
                          ),
                        ],
                        [
                          "CPF/CNPJ",
                          formData.document,
                        ],
                        [
                          "Estabelecimento",
                          formData.name,
                        ],
                        [
                          "Endereço da agenda",
                          `folhaagenda.com.br/${formData.slug}`,
                        ],
                        [
                          "Responsável",
                          formData.ownerName,
                        ],
                        [
                          "WhatsApp",
                          formData.phone ||
                            "Não informado",
                        ],
                      ] as [
                        string,
                        string,
                      ][]
                    ).map(
                      ([
                        label,
                        value,
                      ]) => (
                        <div
                          key={label}
                          className="border-b border-slate-200 pb-3 last:border-0 last:pb-0"
                        >
                          <dt className="text-xs font-bold text-slate-600">
                            {label}
                          </dt>

                          <dd className="mt-1 break-words text-sm font-semibold text-ink">
                            {value}
                          </dd>
                        </div>
                      ),
                    )}
                  </div>

                  {/* ========================================================= */}
                  {/* TURNSTILE                                                   */}
                  {/* ========================================================= */}

                  {turnstileSiteKey && (
                    <div className="rounded-2xl border border-slate-200 bg-white p-4">
                      <p className="mb-3 text-xs font-semibold text-slate-700">
                        Verificação de segurança
                      </p>

                      <TurnstileChallenge
                        key={turnstileAttempt}
                        siteKey={
                          turnstileSiteKey
                        }
                        action="register"
                        onToken={(
                          token,
                        ) => {
                          setFormData(
                            (prev) => ({
                              ...prev,
                              turnstileToken:
                                token,
                            }),
                          );

                          /**
                           * Se a validação foi concluída,
                           * removemos o erro visual anterior.
                           */
                          if (token) {
                            clearFieldError(
                              "turnstile",
                            );
                          }
                        }}
                        onError={() => {
                          setFormData(
                            (prev) => ({
                              ...prev,
                              turnstileToken:
                                "",
                            }),
                          );

                          setFieldError(
                            (prev) => ({
                              ...prev,
                              turnstile:
                                "Não foi possível concluir a verificação de segurança. Tente novamente.",
                            }),
                          );
                        }}
                        onExpired={() => {
                          setFormData(
                            (prev) => ({
                              ...prev,
                              turnstileToken:
                                "",
                            }),
                          );

                          setFieldError(
                            (prev) => ({
                              ...prev,
                              turnstile:
                                "A verificação de segurança expirou. Faça a verificação novamente.",
                            }),
                          );
                        }}
                      />

                      {fieldError.turnstile && (
                        <p
                          className="mt-2 text-xs font-semibold text-red-600"
                          role="alert"
                        >
                          {
                            fieldError.turnstile
                          }
                        </p>
                      )}
                    </div>
                  )}

                  <p className="text-xs leading-5 text-slate-600">
                    Nenhuma cobrança será feita agora.
                  </p>

                  <div className="grid gap-3 sm:grid-cols-[auto_1fr]">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        setError("");
                        setInfo("");

                        /**
                         * O token Turnstile é descartado ao voltar.
                         *
                         * Isso evita reutilizar um token antigo.
                         */
                        setFormData(
                          (prev) => ({
                            ...prev,
                            turnstileToken:
                              "",
                          }),
                        );

                        setFieldError(
                          (prev) => {
                            const next = {
                              ...prev,
                            };

                            delete next.turnstile;

                            return next;
                          },
                        );

                        setStep(2);
                      }}
                      className="inline-flex h-14 items-center justify-center gap-2 rounded-xl border border-slate-200 px-5 text-sm font-extrabold text-slate-700 disabled:pointer-events-none disabled:opacity-50"
                    >
                      <ArrowLeft className="h-4 w-4" />
                      Corrigir dados
                    </button>

                    <button
                      type="submit"
                      disabled={
                        loading ||
                        Boolean(
                          turnstileSiteKey &&
                            !formData.turnstileToken,
                        )
                      }
                      className="flex h-14 items-center justify-center gap-2 rounded-xl bg-brand-dark px-5 text-sm font-extrabold text-white transition hover:bg-[#066b56] focus:outline-none focus:ring-4 focus:ring-brand-ink/30 disabled:pointer-events-none disabled:opacity-60"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="h-5 w-5 animate-spin" />
                          Criando sua conta…
                        </>
                      ) : (
                        <>
                          Confirmar e criar conta
                          <Check className="h-4 w-4" />
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}
          <footer className="mt-7 text-center text-xs leading-5 text-muted">
          © {new Date().getFullYear()} FolhaAgenda ·{" "}
          <Link
            href="/cookies?origem=negocios"
            className="font-bold hover:text-brand-ink"
          >
            Cookies
          </Link>
          </footer>
        </section>
      </div>
    </main>
  );
}
