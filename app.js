/* Spike H0 – página de teste. Mede cada item e monta um relatório copiável. Só dados fictícios. */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var R = carregarRelatorio();       // relatório: sobrevive ao redirecionamento do plano B
  var sessao = sessionStorage.getItem("jt_sessao") || "";
  var swVersao = "?";
  var regSw = null;
  var avisoInstalar = null;

  // ------------------------------------------------------------ utilitários
  function agora() { return performance.now(); }
  function ms(t0) { return Math.round(performance.now() - t0); }
  function mediana(v) { var s = v.slice().sort(function (a, b) { return a - b; }); var m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); }
  function resumo(v) { return { n: v.length, mediana: mediana(v), min: Math.min.apply(null, v), max: Math.max.apply(null, v) }; }
  function mb(bytes) { return (bytes / 1048576).toFixed(2) + " MB"; }
  function escrever(id, obj) { $(id).textContent = typeof obj === "string" ? obj : JSON.stringify(obj, null, 2); }

  function carregarRelatorio() {
    try { return JSON.parse(sessionStorage.getItem("jt_relatorio")) || {}; } catch (e) { return {}; }
  }
  function registrar(chave, valor) {
    R[chave] = valor;
    sessionStorage.setItem("jt_relatorio", JSON.stringify(R));
    mostrarRelatorio();
  }
  function mostrarRelatorio() {
    R.manual = {};
    document.querySelectorAll("[data-manual]").forEach(function (c) { R.manual[c.getAttribute("data-manual")] = c.checked; });
    R.observacoes = $("obs").value;
    R.aparelho = aparelho();
    $("relatorio").textContent = "RELATÓRIO SPIKE H0\n" + JSON.stringify(R, null, 2);
  }

  function aparelho() {
    var c = navigator.connection || {};
    return {
      ua: navigator.userAgent,
      standalone: window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true,
      tela: screen.width + "x" + screen.height + " @" + (window.devicePixelRatio || 1),
      rede: c.effectiveType || "?",
      swVersao: swVersao,
      origem: location.origin + location.pathname,
      hora: new Date().toISOString()
    };
  }

  // ------------------------------------------------------------ transporte (o "chamar" da H2)
  /* POST text/plain, sem cabeçalhos extras: requisição "simples", sem preflight. */
  function api(corpo) {
    var t0 = agora();
    return fetch(CONFIG.EXEC_URL, { method: "POST", body: JSON.stringify(corpo), redirect: "follow" })
      .then(function (res) {
        var meta = { status: res.status, redirecionou: res.redirected, hostFinal: new URL(res.url).host };
        return res.text().then(function (txt) {
          var j;
          try { j = JSON.parse(txt); } catch (e) { throw new Error("Resposta não é JSON (" + res.status + "): " + txt.slice(0, 120)); }
          j._cliente = { ms: ms(t0), bytesResposta: txt.length, meta: meta };
          return j;
        });
      });
  }
  function apiOk(corpo) {
    return api(corpo).then(function (j) {
      if (!j.ok) { var e = new Error(j.codigo + ": " + j.erro); e.codigo = j.codigo; throw e; }
      return j;
    });
  }
  function comSessao(corpo) {
    if (!sessao) return Promise.reject(new Error("Entre primeiro (itens 2 e 3)."));
    corpo.sessao = sessao;
    return apiOk(corpo);
  }

  // ------------------------------------------------------------ item 1
  function item1() {
    escrever("out1", "Testando…");
    var tempos = [], detalhes;
    var seq = Promise.resolve();
    for (var i = 0; i < 3; i++) {
      seq = seq.then(function () {
        return apiOk({ acao: "ping" }).then(function (j) { tempos.push(j._cliente.ms); detalhes = { servidorMs: j.ms, meta: j._cliente.meta }; });
      });
    }
    return seq.then(function () {
      var r = { ok: true, cors: "resposta JSON lida", tempos: tempos, detalhes: detalhes };
      escrever("out1", r); registrar("item1_cors", r);
    }).catch(function (e) {
      var r = { ok: false, erro: String(e.message || e) };
      escrever("out1", r); registrar("item1_cors", r);
    });
  }

  // ------------------------------------------------------------ itens 2 e 3: login
  function novoNonce() {
    var a = new Uint8Array(16); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
  }

  function entrarComToken(idToken, metodo, nonce, tInicio) {
    escrever("out2", "Conferindo o token no servidor…");
    var t0 = agora();
    return apiOk({ acao: "login", idToken: idToken, nonce: nonce || undefined }).then(function (j) {
      sessao = j.dados.sessao;
      sessionStorage.setItem("jt_sessao", sessao);
      var r = {
        ok: true, metodo: metodo, email: j.dados.email, standalone: aparelho().standalone,
        msLoginServidorIdaVolta: ms(t0), msServidor: j.ms, msTokeninfo: j.dados.msTokeninfo,
        msDesdeOClique: tInicio ? Math.round(Date.now() - tInicio) : null
      };
      return comSessao({ acao: "chamar", fn: "quemSouEu", args: [] }).then(function (q) {
        r.primeiraChamadaComSessaoMs = q._cliente.ms;
        r.sessaoConferida = q.dados.email === r.email;
        escrever("out2", r); registrar("item2_3_login_" + metodo, r);
        return gravarAgendaOffline();
      });
    }).catch(function (e) {
      var r = { ok: false, metodo: metodo, erro: String(e.message || e) };
      escrever("out2", r); registrar("item2_3_login_" + metodo, r);
    });
  }

  function iniciarGis() {
    if (!CONFIG.CLIENT_ID) { $("semCliente").hidden = false; return; }
    if (!window.google || !google.accounts || !google.accounts.id) { setTimeout(iniciarGis, 300); return; }
    var nonce = novoNonce();
    google.accounts.id.initialize({
      client_id: CONFIG.CLIENT_ID,
      nonce: nonce,
      auto_select: false,
      cancel_on_tap_outside: true,
      callback: function (resp) {
        var t = Number(sessionStorage.getItem("jt_t_silencioso")) || null;
        sessionStorage.removeItem("jt_t_silencioso");
        entrarComToken(resp.credential, t ? "silencioso_" + resp.select_by : "gis_" + resp.select_by, nonce, t);
      }
    });
    google.accounts.id.renderButton($("botaoGoogle"), { type: "standard", theme: "outline", size: "large", text: "signin_with", locale: "pt-BR" });
    $("btnSilencioso").onclick = function () {
      sessionStorage.setItem("jt_t_silencioso", String(Date.now()));
      google.accounts.id.prompt(function (n) {
        var info = {
          exibido: n.isDisplayed && n.isDisplayed(),
          naoExibidoMotivo: n.getNotDisplayedReason && n.getNotDisplayedReason(),
          puladoMotivo: n.getSkippedReason && n.getSkippedReason(),
          dispensadoMotivo: n.getDismissedReason && n.getDismissedReason()
        };
        registrar("item2_silencioso_notificacao", info);
      });
    };
  }

  /* Plano B: OpenID por redirecionamento (response_type=id_token), volta para esta mesma página. */
  function entrarPorRedirecionamento() {
    if (!CONFIG.CLIENT_ID) { $("semCliente").hidden = false; return; }
    var nonce = novoNonce(), estado = novoNonce();
    var guardar = JSON.stringify({ nonce: nonce, estado: estado, t: Date.now() });
    sessionStorage.setItem("jt_oidc", guardar);
    localStorage.setItem("jt_oidc_teste", guardar);  // só para medir se o sessionStorage sobrevive no iPhone
    var redirect = location.origin + location.pathname;
    var url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
      client_id: CONFIG.CLIENT_ID, redirect_uri: redirect, response_type: "id_token",
      scope: "openid email profile", nonce: nonce, state: estado, prompt: "select_account"
    }).toString();
    location.assign(url);
  }

  function voltouDoRedirecionamento() {
    if (!location.hash || location.hash.indexOf("id_token=") < 0 && location.hash.indexOf("error=") < 0) return;
    var p = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, "", location.pathname);   // tira o token da barra de endereço
    var ss = sessionStorage.getItem("jt_oidc"), ls = localStorage.getItem("jt_oidc_teste");
    localStorage.removeItem("jt_oidc_teste"); sessionStorage.removeItem("jt_oidc");
    var guardado = JSON.parse(ss || ls || "{}");
    var diag = { sessionStorageSobreviveu: !!ss, localStorageSobreviveu: !!ls };
    if (p.get("error")) { registrar("item2_3_login_redirecionamento", { ok: false, erro: p.get("error"), diag: diag }); return; }
    if (p.get("state") !== guardado.estado) { registrar("item2_3_login_redirecionamento", { ok: false, erro: "state diferente", diag: diag }); return; }
    registrar("item2_redirecionamento_diag", diag);
    entrarComToken(p.get("id_token"), "redirecionamento", guardado.nonce, guardado.t);
  }

  function sair() {
    var fim = function () {
      sessao = ""; sessionStorage.removeItem("jt_sessao");
      if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
      apagarAgendaOffline().then(function (r) { escrever("out2", { saiu: true, indexedDB: r }); registrar("item6_idb_ao_sair", r); });
    };
    if (!sessao) return fim();
    api({ acao: "logout", sessao: sessao }).then(function () {
      // Confere que a sessão antiga foi mesmo invalidada no servidor.
      return api({ acao: "chamar", sessao: sessao, fn: "quemSouEu", args: [] });
    }).then(function (j) { registrar("logout_sessao_antiga", j.ok ? "AINDA VALE (erro)" : j.codigo); fim(); })
      .catch(fim);
  }

  // ------------------------------------------------------------ item 4: latência
  function item4() {
    escrever("out4", "Medindo 20 leituras…");
    var leituras = [], servidor = [], lotes = [], lotesServidor = [];
    var seq = Promise.resolve();
    for (var i = 0; i < 20; i++) {
      seq = seq.then(function () {
        return comSessao({ acao: "chamar", fn: "lerAgenda", args: [] }).then(function (j) {
          leituras.push(j._cliente.ms); servidor.push(j.ms);
          escrever("out4", "Leituras: " + leituras.length + "/20");
        });
      });
    }
    var lote = [{ fn: "lerAgenda", args: [] }, { fn: "lerPacientes", args: [] }, { fn: "lerServicos", args: [] }, { fn: "quemSouEu", args: [] }];
    for (var k = 0; k < 5; k++) {
      seq = seq.then(function () {
        return comSessao({ acao: "lote", lote: lote }).then(function (j) {
          if (!j.dados.every(function (x) { return x.ok; })) throw new Error("Uma chamada do lote falhou: " + JSON.stringify(j.dados));
          lotes.push(j._cliente.ms); lotesServidor.push(j.ms);
          escrever("out4", "Lotes: " + lotes.length + "/5");
        });
      });
    }
    return seq.then(function () {
      var r = { ok: mediana(leituras) <= 2000, meta: "mediana ≤ 2000 ms",
        leitura: resumo(leituras), leituraServidor: resumo(servidor),
        lote4: resumo(lotes), lote4Servidor: resumo(lotesServidor), todas: leituras };
      escrever("out4", r); registrar("item4_latencia", r);
    }).catch(function (e) { var r = { ok: false, erro: String(e.message || e) }; escrever("out4", r); registrar("item4_latencia", r); });
  }

  // ------------------------------------------------------------ item 5: 10 MB
  /* PDF válido de ~10 MB: 1 página com texto + um objeto de enchimento com bytes aleatórios. */
  function gerarPdf10MB() {
    var enc = new TextEncoder(), partes = [], pos = 0, offs = [];
    function add(x) { var b = typeof x === "string" ? enc.encode(x) : x; partes.push(b); pos += b.length; }
    function obj(n, s) { offs[n] = pos; add(n + " 0 obj\n" + s + "\nendobj\n"); }
    add("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
    obj(3, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>");
    var txt = "BT /F1 24 Tf 60 760 Td (Spike H0 - PDF de 10 MB) Tj 0 -40 Td (" + new Date().toISOString() + ") Tj ET";
    obj(4, "<< /Length " + txt.length + " >>\nstream\n" + txt + "\nendstream");
    obj(5, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
    var n = 10 * 1024 * 1024 - 2048, rnd = new Uint8Array(n);
    for (var i = 0; i < n; i += 65536) crypto.getRandomValues(rnd.subarray(i, Math.min(n, i + 65536)));
    offs[6] = pos;
    add("6 0 obj\n<< /Length " + n + " >>\nstream\n"); add(rnd); add("\nendstream\nendobj\n");
    var xref = pos, x = "xref\n0 7\n0000000000 65535 f \n";
    for (var k = 1; k <= 6; k++) x += ("000000000" + offs[k]).slice(-10) + " 00000 n \n";
    add(x + "trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
    return new Blob(partes, { type: "application/pdf" });
  }
  function blobParaBase64(blob) {
    return new Promise(function (ok, falha) {
      var fr = new FileReader();
      fr.onload = function () { ok(String(fr.result).split(",")[1]); };
      fr.onerror = function () { falha(fr.error); };
      fr.readAsDataURL(blob);
    });
  }
  function base64ParaBytes(b64) {
    var bin = atob(b64), n = bin.length, out = new Uint8Array(n);
    for (var i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function sha256(buf) {
    return crypto.subtle.digest("SHA-256", buf).then(function (h) {
      return Array.prototype.map.call(new Uint8Array(h), function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
    });
  }
  function mostrarPdf(bytes, idFrame, idLink) {
    var url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    $(idFrame).src = url; $(idFrame).hidden = false;
    $(idLink).href = url; $(idLink).hidden = false;
  }

  function item5() {
    escrever("out5", "Gerando PDF de 10 MB…");
    var r = {}, blob, hashOriginal, t0;
    blob = gerarPdf10MB();
    r.tamanho = mb(blob.size);
    return blob.arrayBuffer().then(sha256).then(function (h) {
      hashOriginal = h; return blobParaBase64(blob);
    }).then(function (b64) {
      escrever("out5", "Enviando " + r.tamanho + "…");
      r.bytesCorpoEnvio = mb(b64.length);
      t0 = agora();
      return comSessao({ acao: "upload", nome: "spike-10mb.pdf", tipo: "application/pdf", base64: b64 });
    }).then(function (j) {
      r.uploadMs = ms(t0); r.uploadServidor = { ms: j.ms, msDecode: j.dados.msDecode, msDrive: j.dados.msDrive, tamanho: j.dados.tamanho };
      escrever("out5", "Baixando…");
      t0 = agora();
      return comSessao({ acao: "download", id: j.dados.id });
    }).then(function (j) {
      r.downloadMs = ms(t0); r.downloadServidorMs = j.ms; r.bytesResposta = mb(j._cliente.bytesResposta);
      var t1 = agora(); var bytes = base64ParaBytes(j.dados.base64); r.decodificarNoAparelhoMs = ms(t1);
      mostrarPdf(bytes, "ver5", "abrir5");
      return sha256(bytes);
    }).then(function (h) {
      r.integro = h === hashOriginal; r.ok = r.integro;
      escrever("out5", r); registrar("item5_10mb", r);
    }).catch(function (e) { r.ok = false; r.erro = String(e.message || e); escrever("out5", r); registrar("item5_10mb", r); });
  }

  // ------------------------------------------------------------ item 6: PWA
  function registrarSw() {
    if (!("serviceWorker" in navigator)) { registrar("item6_sw", "sem suporte a service worker"); return; }
    navigator.serviceWorker.register("sw.js").then(function (reg) {
      regSw = reg;
      if (reg.waiting && navigator.serviceWorker.controller) mostrarAtualizar();
      reg.addEventListener("updatefound", function () {
        var novo = reg.installing;
        novo.addEventListener("statechange", function () {
          if (novo.state === "installed" && navigator.serviceWorker.controller) mostrarAtualizar();
        });
      });
      pedirVersao();
    });
    navigator.serviceWorker.addEventListener("message", function (e) {
      if (e.data && e.data.tipo === "versao") { swVersao = e.data.versao; $("versao").textContent = "Versão " + swVersao; mostrarRelatorio(); }
    });
    var recarregando = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (recarregando) return; recarregando = true;
      sessionStorage.setItem("jt_atualizou_de", swVersao);
      location.reload();
    });
  }
  function pedirVersao() {
    if (navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage({ tipo: "versao" });
    else setTimeout(function () { if (navigator.serviceWorker.controller) pedirVersao(); }, 1000);
  }
  function mostrarAtualizar() {
    $("faixaAtualizar").hidden = false;
    registrar("item6_aviso_nova_versao", { visto: true, de: swVersao, hora: new Date().toISOString() });
  }

  var IDB = "jt-spike", LOJA = "agendaDia";
  function abrirIdb() {
    return new Promise(function (ok, falha) {
      var r = indexedDB.open(IDB, 1);
      r.onupgradeneeded = function () { r.result.createObjectStore(LOJA, { keyPath: "id" }); };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { falha(r.error); };
    });
  }
  function contarIdb() {
    return abrirIdb().then(function (db) {
      return new Promise(function (ok) {
        var q = db.transaction(LOJA).objectStore(LOJA).count();
        q.onsuccess = function () { db.close(); ok(q.result); };
        q.onerror = function () { db.close(); ok(-1); };
      });
    });
  }
  function gravarAgendaOffline() {
    // Recorte mínimo do §5.3 (só para medir o IndexedDB; dados fictícios).
    return comSessao({ acao: "chamar", fn: "lerAgenda", args: [] }).then(function (j) {
      return abrirIdb().then(function (db) {
        return new Promise(function (ok) {
          var tx = db.transaction(LOJA, "readwrite"), loja = tx.objectStore(LOJA);
          j.dados.forEach(function (a) { loja.put({ id: a.id, hora: a.hora, paciente: a.paciente, terapeuta: a.terapeuta, servico: a.servico, status: a.status }); });
          tx.oncomplete = function () { db.close(); ok(); };
        });
      });
    }).then(contarIdb).then(function (n) { registrar("item6_idb_gravado", { registros: n }); });
  }
  function apagarAgendaOffline() {
    return new Promise(function (ok) {
      var r = indexedDB.deleteDatabase(IDB);
      r.onsuccess = r.onerror = r.onblocked = function () { ok(); };
    }).then(function () {
      if (indexedDB.databases) return indexedDB.databases().then(function (l) { return l.some(function (d) { return d.name === IDB; }); });
      return null;
    }).then(function (existe) {
      return { bancoApagado: existe === null ? "não dá para listar (conferir abrindo)" : !existe };
    });
  }

  // ------------------------------------------------------------ item 7: 3 fotos → PDF
  function fotoDeTeste(n) {
    var c = document.createElement("canvas"); c.width = 1600; c.height = 1200;
    var g = c.getContext("2d");
    var grad = g.createLinearGradient(0, 0, 1600, 1200); grad.addColorStop(0, "#e6eee5"); grad.addColorStop(1, "#7e9a7e");
    g.fillStyle = grad; g.fillRect(0, 0, 1600, 1200);
    for (var i = 0; i < 4000; i++) { g.fillStyle = "rgba(36,53,42," + Math.random() * 0.15 + ")"; g.fillRect(Math.random() * 1600, Math.random() * 1200, 6, 6); }
    g.fillStyle = "#24352a"; g.font = "bold 90px sans-serif"; g.fillText("Página " + n + " – documento fictício", 80, 200);
    return new Promise(function (ok) { c.toBlob(ok, "image/jpeg", 0.8); });
  }
  /* Reduz no aparelho: lado maior ≤ 1600 px, JPEG 0,8 (regra da H5). */
  function reduzir(arquivo) {
    return createImageBitmap(arquivo).then(function (bmp) {
      var esc = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      var c = document.createElement("canvas"); c.width = Math.round(bmp.width * esc); c.height = Math.round(bmp.height * esc);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      return new Promise(function (ok) { c.toBlob(ok, "image/jpeg", 0.8); });
    });
  }
  function item7() {
    escrever("out7", "Preparando fotos…");
    var r = {}, t0 = agora();
    var escolhidas = Array.prototype.slice.call($("fotos").files || [], 0, 3);
    r.origem = escolhidas.length ? "câmera/galeria (" + escolhidas.length + ")" : "fotos de teste geradas";
    var fotos = escolhidas.length ? Promise.all(escolhidas.map(reduzir)) : Promise.all([1, 2, 3].map(fotoDeTeste));
    return fotos.then(function (blobs) {
      r.prepararNoAparelhoMs = ms(t0);
      r.tamanhos = blobs.map(function (b) { return mb(b.size); });
      return Promise.all(blobs.map(blobParaBase64));
    }).then(function (b64s) {
      escrever("out7", "Enviando e juntando no servidor…");
      t0 = agora();
      return comSessao({ acao: "pdfFotos", fotos: b64s });
    }).then(function (j) {
      r.totalMs = ms(t0); r.servidorMs = j.ms; r.msDoc = j.dados.msDoc; r.msPdf = j.dados.msPdf;
      r.paginas = j.dados.paginas; r.pdf = mb(j.dados.tamanho); r.ok = true;
      mostrarPdf(base64ParaBytes(j.dados.base64), "ver7", "abrir7");
      escrever("out7", r); registrar("item7_pdf_fotos", r);
    }).catch(function (e) { r.ok = false; r.erro = String(e.message || e); escrever("out7", r); registrar("item7_pdf_fotos", r); });
  }

  // ------------------------------------------------------------ relatório
  function copiar() {
    mostrarRelatorio();
    var txt = $("relatorio").textContent;
    var manual = function () { var t = $("copiaManual"); t.hidden = false; t.value = txt; t.select(); document.execCommand && document.execCommand("copy"); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(function () { $("btnCopiar").textContent = "Copiado ✓"; setTimeout(function () { $("btnCopiar").textContent = "Copiar relatório"; }, 2000); }, manual);
    } else manual();
  }

  // ------------------------------------------------------------ início
  document.addEventListener("securitypolicyviolation", function (e) {
    var l = R.csp_violacoes || [];
    l.push(e.violatedDirective + " " + e.blockedURI);
    registrar("csp_violacoes", l.slice(-10));
  });
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); avisoInstalar = e; $("btnInstalar").hidden = false; });
  window.addEventListener("appinstalled", function () { registrar("item6_instalado", { evento: "appinstalled", hora: new Date().toISOString() }); });
  $("btnInstalar").onclick = function () {
    if (!avisoInstalar) return;
    avisoInstalar.prompt();
    avisoInstalar.userChoice.then(function (c) { registrar("item6_instalar_escolha", c.outcome); avisoInstalar = null; $("btnInstalar").hidden = true; });
  };
  if (/iPhone|iPad/.test(navigator.userAgent) && !aparelho().standalone) $("dicaIos").hidden = false;

  $("btn1").onclick = item1;
  $("btnRedir").onclick = entrarPorRedirecionamento;
  $("btnSair").onclick = sair;
  $("btn4").onclick = item4;
  $("btn5").onclick = item5;
  $("btn7").onclick = item7;
  $("btnSwUpdate").onclick = function () { if (regSw) regSw.update().then(function () { escrever("out6", "Procurei. Se houver versão nova, a faixa amarela aparece."); }); };
  $("btnIdb").onclick = function () { contarIdb().then(function (n) { escrever("out6", { registrosAgendaDia: n }); }); };
  $("btnAtualizar").onclick = function () { if (regSw && regSw.waiting) regSw.waiting.postMessage({ tipo: "pular" }); };
  $("btnTudo").onclick = function () { item1().then(item4).then(item5).then(item7); };
  $("btnCopiar").onclick = copiar;
  $("btnLimpar").onclick = function () { R = {}; sessionStorage.removeItem("jt_relatorio"); mostrarRelatorio(); };
  document.querySelectorAll("[data-manual]").forEach(function (c) { c.onchange = mostrarRelatorio; });
  $("obs").oninput = mostrarRelatorio;

  var atualizouDe = sessionStorage.getItem("jt_atualizou_de");
  if (atualizouDe) { sessionStorage.removeItem("jt_atualizou_de"); setTimeout(function () { registrar("item6_atualizou", { de: atualizouDe, para: swVersao }); }, 1500); }

  escrever("aparelho", aparelho());
  if (sessao) escrever("out2", "Sessão aberta nesta aba.");
  registrarSw();
  voltouDoRedirecionamento();
  iniciarGis();
  mostrarRelatorio();
})();
