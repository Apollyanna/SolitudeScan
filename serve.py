#!/usr/bin/env python3
"""Servidor estático do SolitudeScan.

Responsabilidades:
1. Servir os arquivos do site sem depender de plataforma específica.
2. Resolver URLs limpas usadas nos links do site (/termos, /privacidade,
   /contato, /denuncia, /404) para os arquivos .html correspondentes.
3. Aplicar os cabeçalhos de segurança também na resposta HTTP (o arquivo
   _headers cobre apenas provedores que o interpretam, como a Netlify).
"""

import hashlib
import hmac
import json
import os
import urllib.error
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

RAIZ = os.path.dirname(os.path.abspath(__file__))

CABECALHOS_SEGURANCA = {
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "geolocation=(), microphone=(), camera=(), payment=()",
    "Content-Security-Policy": (
        "default-src 'self'; "
        "connect-src 'self' https://*.supabase.co wss://*.supabase.co; "
        "img-src 'self' https: data: blob:; "
        "media-src 'self' https: blob:; "
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com; "
        "font-src https://fonts.gstatic.com https://cdnjs.cloudflare.com data:; "
        "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com; "
        "worker-src 'self' blob: https://cdnjs.cloudflare.com; "
        "manifest-src 'self'; object-src 'none'; "
        "frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    ),
}

# Rotas amigáveis -> arquivo real.
URLS_LIMPA = {
    "/termos": "termos.html",
    "/privacidade": "privacidade.html",
    "/contato": "contato.html",
    "/denuncia": "denuncia.html",
    "/sobre": "sobre.html",
    "/faq": "faq.html",
    # Áreas privadas: entregam a aplicação, mas com X-Robots-Tag de bloqueio.
    "/painel": "index.html",
    "/conta": "index.html",
    "/perfil": "index.html",
    "/biblioteca": "index.html",
    "/admin": "index.html",
}

# Rotas que nunca devem ser indexadas (área logada, painel e API).
ROTAS_PRIVADAS = {
    "/painel", "/conta", "/perfil", "/biblioteca", "/admin",
    "/login", "/cadastro", "/recuperar-senha", "/api",
}


def rota_privada(caminho):
    """True para rotas de área privada (noindex no cabeçalho HTTP)."""
    limpo = (caminho or "/").split("?")[0].rstrip("/") or "/"
    if limpo in ROTAS_PRIVADAS:
        return True
    return any(limpo.startswith(prefixo + "/") for prefixo in ("/api", "/painel", "/conta"))


# Status que um provedor usa para informar pagamento aprovado.
STATUS_PAGO = {
    "pago", "paid", "confirmado", "confirmed", "approved", "aprovado",
    "received", "concluido", "concluído", "succeeded",
}

TAMANHO_MAXIMO_CORPO = 65536


def responder_json(handler, codigo, dados):
    """Responde JSON com no-store (webhook e diagnóstico não são cacheados)."""
    corpo = json.dumps(dados, ensure_ascii=False).encode("utf-8")
    handler.send_response(codigo)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(corpo)))
    handler.send_header("Cache-Control", "no-store")
    handler.end_headers()
    if handler.command != "HEAD":
        handler.wfile.write(corpo)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=RAIZ, **kwargs)

    def end_headers(self):
        for nome, valor in CABECALHOS_SEGURANCA.items():
            self.send_header(nome, valor)
        # Área privada e API não entram em índice de busca nem em cache público.
        if rota_privada(self.path):
            self.send_header("X-Robots-Tag", "noindex, nofollow, noarchive")
        # HTML e JS sempre revalidados; assets versionados podem cachear.
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def translate_path(self, path):
        caminho = super().translate_path(path)
        if not os.path.exists(caminho) or os.path.isdir(caminho):
            alvo = URLS_LIMPA.get(path.split("?")[0].rstrip("/"))
            if alvo:
                return os.path.join(RAIZ, alvo)
            if os.path.isdir(caminho):
                indice = os.path.join(caminho, "index.html")
                if os.path.exists(indice):
                    return indice
        return caminho

    def _eh_pagina_404(self):
        return self.path.split("?")[0].rstrip("/") in ("/404", "/404.html")

    def do_GET(self):
        # A página de erro deve ser entregue com status 404 (e não 200),
        # tanto em acesso direto quanto como fallback de rota inexistente.
        if self._eh_pagina_404():
            self.send_error(404)
            return
        super().do_GET()

    def do_HEAD(self):
        if self._eh_pagina_404():
            self.send_error(404)
            return
        super().do_HEAD()

    # ------------------------------------------------------------------
    # POST: webhook de pagamento e registro de erro do frontend
    # ------------------------------------------------------------------
    def do_POST(self):
        rota = self.path.split("?")[0].rstrip("/")
        if rota == "/api/pix/webhook":
            return self._webhook_pix()
        if rota == "/api/client-error":
            return self._erro_cliente()
        return responder_json(self, 404, {"error": "rota_inexistente"})

    def _ler_corpo(self):
        try:
            tamanho = int(self.headers.get("Content-Length") or 0)
        except (TypeError, ValueError):
            return None
        if tamanho <= 0 or tamanho > TAMANHO_MAXIMO_CORPO:
            return None
        return self.rfile.read(tamanho)

    def _webhook_pix(self):
        segredo = os.environ.get("PIX_WEBHOOK_SECRET", "").strip()
        supabase = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
        chave = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()

        # Sem configuração não existe liberação: nunca responder sucesso falso.
        if not segredo or not supabase or not chave:
            return responder_json(self, 503, {"error": "webhook_nao_configurado"})

        corpo = self._ler_corpo()
        if corpo is None:
            return responder_json(self, 400, {"error": "corpo_invalido"})

        assinatura = (self.headers.get("X-Pix-Signature") or "").strip().lower()
        if assinatura.startswith("sha256="):
            assinatura = assinatura[7:]
        esperada = hmac.new(segredo.encode("utf-8"), corpo, hashlib.sha256).hexdigest()
        if not assinatura or not hmac.compare_digest(assinatura, esperada):
            print("[webhook] assinatura invalida", flush=True)
            return responder_json(self, 401, {"error": "assinatura_invalida"})

        try:
            dados = json.loads(corpo.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return responder_json(self, 400, {"error": "json_invalido"})
        if not isinstance(dados, dict):
            return responder_json(self, 400, {"error": "json_invalido"})

        evento = str(
            dados.get("id") or dados.get("event_id") or dados.get("evento_id") or ""
        ).strip()
        solicitacao = str(
            dados.get("payment_request_id")
            or dados.get("txid")
            or dados.get("referencia")
            or ""
        ).strip()
        status = str(dados.get("status") or "").strip().lower()
        valor = dados.get("valor", dados.get("amount"))

        if not evento or not solicitacao:
            return responder_json(
                self, 400,
                {"error": "campos_obrigatorios", "esperado": ["id", "payment_request_id"]},
            )

        if status not in STATUS_PAGO:
            print("[webhook] ignorado status=%s evento=%s" % (status, evento), flush=True)
            return responder_json(self, 200, {"ok": True, "resultado": "ignorado", "status": status})

        carga = json.dumps({
            "p_request": solicitacao,
            "p_evento": evento,
            "p_valor": valor,
        }).encode("utf-8")

        requisicao = urllib.request.Request(
            supabase + "/rest/v1/rpc/confirmar_pagamento_pix",
            data=carga,
            method="POST",
            headers={
                "apikey": chave,
                "Authorization": "Bearer " + chave,
                "Content-Type": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(requisicao, timeout=10) as resposta:
                bruto = resposta.read() or b'""'
        except urllib.error.HTTPError as erro:
            print("[webhook] supabase http %s evento=%s" % (erro.code, evento), flush=True)
            return responder_json(self, 502, {"error": "falha_supabase", "status": erro.code})
        except Exception as erro:  # rede, DNS, timeout
            print("[webhook] supabase falhou: %s" % type(erro).__name__, flush=True)
            return responder_json(self, 502, {"error": "falha_supabase"})

        try:
            resultado = json.loads(bruto.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            resultado = None
        if not isinstance(resultado, str):
            resultado = "resposta_invalida"

        print(
            "[webhook] evento=%s solicitacao=%s resultado=%s" % (evento, solicitacao, resultado),
            flush=True,
        )
        return responder_json(self, 200, {"ok": True, "resultado": resultado})

    def _erro_cliente(self):
        corpo = self._ler_corpo()
        if corpo is None:
            return responder_json(self, 400, {"error": "corpo_invalido"})
        try:
            dados = json.loads(corpo.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return responder_json(self, 400, {"error": "json_invalido"})
        if not isinstance(dados, dict):
            dados = {"mensagem": str(dados)}

        # Registro mínimo: sem IP completo, sem token, sem dados pessoais.
        registro = {
            "tipo": "erro_cliente",
            "mensagem": str(dados.get("mensagem") or "")[:300],
            "pagina": str(dados.get("pagina") or "")[:200],
            "origem": str(dados.get("origem") or "")[:200],
            "linha": str(dados.get("linha") or "")[:20],
            "navegador": (self.headers.get("User-Agent") or "")[:160],
        }
        print(json.dumps(registro, ensure_ascii=False), flush=True)
        return responder_json(self, 200, {"ok": True})

    def log_message(self, formato, *args):
        # Não registra query strings nem IPs completos em produção.
        print("%s - %s" % (self.address_string(), formato % args), flush=True)

    def send_error(self, codigo, mensagem=None, explicacao=None):
        if codigo == 404:
            pagina = os.path.join(RAIZ, "404.html")
            if os.path.exists(pagina):
                with open(pagina, "rb") as arquivo:
                    corpo = arquivo.read()
                self.send_response(404)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(corpo)))
                self.end_headers()
                if self.command != "HEAD":
                    self.wfile.write(corpo)
                return
        super().send_error(codigo, mensagem, explicacao)


if __name__ == "__main__":
    porta = int(os.environ.get("PORT", "3000"))
    servidor = ThreadingHTTPServer(("0.0.0.0", porta), Handler)
    print("SolitudeScan servindo em 0.0.0.0:%d" % porta, flush=True)
    servidor.serve_forever()
