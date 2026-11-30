"use client";

import {
  useCallback,
  useEffect,
  useRef,
} from "react";

/**
 * ============================================================================
 * TIPOS DO TURNSTILE
 * ============================================================================
 */

type TurnstileWidgetId = string;

type TurnstileRenderOptions = {
  sitekey: string;

  callback: (token: string) => void;

  "expired-callback": () => void;

  "error-callback": () => void;

  "timeout-callback": () => void;

  action?: string;

  theme?: "auto" | "light" | "dark";

  language?: string;

  appearance?: "always" | "execute" | "interaction-only";

  tabindex?: number;
};

type TurnstileApi = {
  render: (
    element: HTMLElement,
    options: TurnstileRenderOptions,
  ) => TurnstileWidgetId;

  reset?: (
    widgetId?: TurnstileWidgetId,
  ) => void;

  remove?: (
    widgetId: TurnstileWidgetId,
  ) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/**
 * ============================================================================
 * PROPS
 * ============================================================================
 */

type Props = {
  /**
   * Site key pública do Turnstile.
   *
   * Nunca deve ser o secret.
   */
  siteKey: string;

  /**
   * Token produzido pelo Turnstile.
   *
   * "" significa que não existe token válido atualmente.
   */
  onToken: (token: string) => void;

  /**
   * Finalidade do token.
   *
   * Exemplos:
   *
   *   register
   *   booking_hold
   */
  action?: string;

  /**
   * Tema visual.
   */
  theme?: "auto" | "light" | "dark";

  /**
   * Idioma.
   *
   * "auto" deixa o Turnstile decidir.
   */
  language?: string;

  /**
   * Callback opcional para erros.
   */
  onError?: () => void;

  /**
   * Callback opcional quando o token expira.
   */
  onExpired?: () => void;
};

/**
 * ============================================================================
 * CONSTANTES
 * ============================================================================
 */

const TURNSTILE_SCRIPT_SELECTOR =
  'script[data-turnstile="true"]';

const TURNSTILE_SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/**
 * ============================================================================
 * COMPONENT
 * ============================================================================
 */

export function TurnstileChallenge({
  siteKey,
  onToken,
  action = "register",
  theme = "auto",
  language = "auto",
  onError,
  onExpired,
}: Props) {
  /**
   * Container onde o Turnstile será renderizado.
   */
  const containerRef =
    useRef<HTMLDivElement>(null);

  /**
   * ID do widget atual.
   *
   * Ref evita renderizações desnecessárias.
   */
  const widgetIdRef =
    useRef<TurnstileWidgetId | null>(null);

  /**
   * Mantemos os callbacks atuais sem precisar recriar
   * o widget toda vez que o componente pai renderiza.
   */
  const onTokenRef =
    useRef(onToken);

  const onErrorRef =
    useRef(onError);

  const onExpiredRef =
    useRef(onExpired);

  /**
   * Estado interno para evitar callbacks depois do unmount.
   */
  const disposedRef =
    useRef(false);

  /**
   * --------------------------------------------------------------------------
   * CALLBACKS
   * --------------------------------------------------------------------------
   */

  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    onExpiredRef.current = onExpired;
  }, [onExpired]);

  /**
   * --------------------------------------------------------------------------
   * EMIT TOKEN
   * --------------------------------------------------------------------------
   */

  const emitToken = useCallback(
    (token: string) => {
      if (disposedRef.current) {
        return;
      }

      onTokenRef.current(token);
    },
    [],
  );

  /**
   * --------------------------------------------------------------------------
   * REMOVE WIDGET
   * --------------------------------------------------------------------------
   */

  const removeWidget = useCallback(() => {
    const widgetId =
      widgetIdRef.current;

    if (!widgetId) {
      return;
    }

    try {
      window.turnstile?.remove?.(
        widgetId,
      );
    } catch {
      /**
       * O Turnstile pode já ter removido o widget.
       *
       * Não deixamos uma exceção de cleanup quebrar o React.
       */
    }

    widgetIdRef.current = null;

    /**
     * Garantimos que não fique DOM antigo dentro do container.
     */
    if (containerRef.current) {
      containerRef.current.replaceChildren();
    }
  }, []);

  /**
   * --------------------------------------------------------------------------
   * RESET PÚBLICO
   * --------------------------------------------------------------------------
   *
   * Atualmente não expomos via ref porque o componente não precisa disso
   * para o fluxo normal.
   *
   * O próprio widget será recriado quando necessário.
   */

  useEffect(() => {
    /**
     * Cada montagem recebe seu próprio lifecycle.
     */
    disposedRef.current = false;

    let disposed = false;

    let scriptElement:
      | HTMLScriptElement
      | null = null;

    let scriptLoadHandler:
      | (() => void)
      | null = null;

    let scriptErrorHandler:
      | (() => void)
      | null = null;

    let apiPollTimer:
      | ReturnType<typeof setInterval>
      | null = null;

    /**
     * ------------------------------------------------------------------------
     * Renderiza o widget
     * ------------------------------------------------------------------------
     */

    const renderWidget = () => {
      if (
        disposed ||
        disposedRef.current ||
        !containerRef.current ||
        !window.turnstile ||
        !siteKey.trim()
      ) {
        return;
      }

      /**
       * Evita widgets duplicados.
       */
      removeWidget();

      if (
        !containerRef.current ||
        !window.turnstile
      ) {
        return;
      }

      try {
        const widgetId =
          window.turnstile.render(
            containerRef.current,
            {
              sitekey: siteKey.trim(),

              action:
                action.trim() ||
                "register",

              theme,

              language,

              /**
               * Mantemos o widget visível.
               * Isso é especialmente importante no cadastro e no fluxo
               * público de agendamento: o usuário precisa conseguir ver
               * claramente a verificação.
               */
              appearance: "always",

              tabindex: 0,

              callback: (
                token: string,
              ) => {
                /**
                 * Token vazio nunca deve ser considerado válido.
                 *
                 * Mesmo assim repassamos "" para o estado do formulário
                 * ficar explicitamente inválido.
                 */
                emitToken(
                  typeof token ===
                    "string"
                    ? token
                    : "",
                );
              },

              "expired-callback":
                () => {
                  emitToken("");

                  if (
                    !disposedRef.current
                  ) {
                    onExpiredRef.current?.();
                  }
                },

              "error-callback":
                () => {
                  emitToken("");

                  if (
                    !disposedRef.current
                  ) {
                    onErrorRef.current?.();
                  }
                },

              "timeout-callback":
                () => {
                  emitToken("");

                  if (
                    !disposedRef.current
                  ) {
                    onErrorRef.current?.();
                  }
                },
            },
          );

        /**
         * O componente pode ter sido desmontado durante render().
         *
         * Se isso acontecer, removemos imediatamente o widget recém-criado.
         */
        if (
          disposed ||
          disposedRef.current
        ) {
          try {
            window.turnstile?.remove?.(
              widgetId,
            );
          } catch {
            // noop
          }

          return;
        }

        widgetIdRef.current =
          widgetId;
      } catch (error) {
        console.error(
          "[TurnstileChallenge] Falha ao renderizar widget:",
          error,
        );

        emitToken("");

        if (
          !disposedRef.current
        ) {
          onErrorRef.current?.();
        }
      }
    };

    /**
     * ------------------------------------------------------------------------
     * Script já carregado
     * ------------------------------------------------------------------------
     */

    if (window.turnstile) {
      renderWidget();

      return () => {
        disposed = true;
        disposedRef.current = true;

        removeWidget();
      };
    }

    /**
     * ------------------------------------------------------------------------
     * Script já está sendo carregado
     * ------------------------------------------------------------------------
     *
     * Isso é importante em React Strict Mode e quando existem dois
     * componentes Turnstile na mesma página.
     */

    const existingScript =
      document.querySelector<HTMLScriptElement>(
        TURNSTILE_SCRIPT_SELECTOR,
      );

    if (existingScript) {
      scriptElement =
        existingScript;

      scriptLoadHandler =
        () => {
          if (
            !disposed &&
            !disposedRef.current
          ) {
            renderWidget();
          }
        };

      scriptErrorHandler =
        () => {
          if (
            disposed ||
            disposedRef.current
          ) {
            return;
          }

          console.error(
            "[TurnstileChallenge] Não foi possível carregar o script do Turnstile.",
          );

          emitToken("");

          onErrorRef.current?.();
        };

      existingScript.addEventListener(
        "load",
        scriptLoadHandler,
      );

      existingScript.addEventListener(
        "error",
        scriptErrorHandler,
      );

      /**
       * Se o script já existir, o evento `load` pode ter acontecido antes
       * deste componente montar. Nesse caso não podemos depender apenas
       * do listener de load.
       */
      apiPollTimer = setInterval(() => {
        if (disposed || disposedRef.current) {
          return;
        }

        if (window.turnstile) {
          if (apiPollTimer) {
            clearInterval(apiPollTimer);
            apiPollTimer = null;
          }

          renderWidget();
        }
      }, 100);
    } else {
      /**
       * ----------------------------------------------------------------------
       * Cria o script global
       * ----------------------------------------------------------------------
       */

      scriptElement =
        document.createElement(
          "script",
        );

      scriptElement.src =
        TURNSTILE_SCRIPT_SRC;

      scriptElement.async = true;
      scriptElement.defer = true;

      /**
       * Marca o script para que outros componentes possam reutilizá-lo.
       */
      scriptElement.dataset.turnstile =
        "true";

      scriptLoadHandler =
        () => {
          if (
            !disposed &&
            !disposedRef.current
          ) {
            renderWidget();
          }
        };

      scriptErrorHandler =
        () => {
          if (
            disposed ||
            disposedRef.current
          ) {
            return;
          }

          console.error(
            "[TurnstileChallenge] Erro carregando script do Turnstile.",
          );

          emitToken("");

          onErrorRef.current?.();
        };

      scriptElement.addEventListener(
        "load",
        scriptLoadHandler,
        {
          once: true,
        },
      );

      scriptElement.addEventListener(
        "error",
        scriptErrorHandler,
        {
          once: true,
        },
      );

      document.head.appendChild(
        scriptElement,
      );

      /**
       * Alguns bloqueadores/interceptadores podem atrasar ou impedir o
       * evento load. O polling curto evita que um script já inicializado
       * deixe o container vazio.
       */
      apiPollTimer = setInterval(() => {
        if (disposed || disposedRef.current) {
          return;
        }

        if (window.turnstile) {
          if (apiPollTimer) {
            clearInterval(apiPollTimer);
            apiPollTimer = null;
          }

          renderWidget();
        }
      }, 100);
    }

    /**
     * ------------------------------------------------------------------------
     * Cleanup
     * ------------------------------------------------------------------------
     */

    return () => {
      disposed = true;
      disposedRef.current = true;

      if (
        scriptElement &&
        scriptLoadHandler
      ) {
        scriptElement.removeEventListener(
          "load",
          scriptLoadHandler,
        );
      }

      if (
        scriptElement &&
        scriptErrorHandler
      ) {
        scriptElement.removeEventListener(
          "error",
          scriptErrorHandler,
        );
      }

      if (apiPollTimer) {
        clearInterval(apiPollTimer);
        apiPollTimer = null;
      }

      /**
       * NÃO removemos o script global.
       *
       * Ele pode estar sendo usado por outro componente.
       */
      removeWidget();
    };
  }, [
    siteKey,
    action,
    theme,
    language,
    emitToken,
    removeWidget,
  ]);

  /**
   * --------------------------------------------------------------------------
   * RENDER
   * --------------------------------------------------------------------------
   */

  if (!siteKey.trim()) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      aria-label="Verificação antiabuso"
      data-turnstile-action={
        action
      }
    />
  );
}
