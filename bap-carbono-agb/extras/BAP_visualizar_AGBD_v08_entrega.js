/******************************************************************************
 * BAP — VISUALIZAÇÃO INTEGRADA: LENHOSO (C2/C4) + HERBÁCEO (v08, 2013–2025)
 * ---------------------------------------------------------------------------
 * Novidades em relação à v04:
 * - Coleções anuais C2 v3 e C4 v1 com seletor de ano (deslizante) no painel.
 * - "Composto": cada pixel recebe o modelo da sua classe no MapBiomas C11 DO MESMO ANO
 *   (floresta -> agbd_floresta, savana -> agbd_savana); fora disso fica vazio.
 *   As bandas sem máscara (modelo aplicado em todo pixel) ficam como camadas opcionais.
 * - Diferença C4 − C2 no ano e mudança no ano em relação a um ano de referência.
 * - Inspector: valores do ano + gráfico da série 2013–2025 (C2 e C4) no ponto clicado
 *   e a classe C11 de cada ano.
 * - Carbono herbáceo (GPP) e Landsat acompanham o ano escolhido.
 * - O painel "Mapa × parcelas do IFN" usa sempre o ano do IFN (2018).
 * v06: série herbácea calibrada na BAP (BAP_herbaceo_anual.js) e camada INTEGRADA:
 *   lenhoso (composto da série escolhida) em floresta/savana + herbáceo em 11/12/15,
 *   em AGB (Mg/ha) e em carbono (× FRACAO_C).
 * v07: C4 v2 (máscara corrigida) e integração por PREVALÊNCIA:
 *   em cada pixel e ano, peso lenhoso w = anos em floresta/savana ÷ anos em floresta/savana/herbáceo
 *   numa janela de ±JANELA anos do C11. Integrada = w·lenhoso + (1−w)·herbáceo.
 *   Pixel sempre floresta/savana: só lenhoso; sempre herbáceo: só herbáceo; pixel que alterna
 *   (borda, confusão de classe, savana × campo): média ponderada. Uma conversão real (floresta ->
 *   pastagem) só fica misturada nos ±JANELA anos em volta da troca.
 *   Modos alternativos: 'classe' (troca seca pela classe do ano) e 'classe_similar' (classe do ano,
 *   mas média simples onde lenhoso e herbáceo diferem menos que a tolerância).
 *   Inspector: série de lenhoso, herbáceo, integrada e peso no ponto; COMPARAR PONTOS acumula
 *   cliques num gráfico só (P1, P2, ...), com CSV pelo botão de expandir do gráfico.
 * v08: PRODUTO DE ENTREGA (BAP_entrega_carbono.js) no topo: carbono florestal, herbáceo e total
 *   (t C/ha), com série no ponto e na comparação de pontos.
 ******************************************************************************/

// ===========================================================================
// PARTE 1 · CONFIG
// ===========================================================================
var V = {
  ASSET_BAP: 'projects/ee-arcplan/assets/bap_pantanal_planalto',
  C11: 'projects/mapbiomas-public/assets/brazil/lulc/collection11/' +
       'mapbiomas_brazil_collection11_coverage_v3',

  // coleções anuais (bandas agbd_floresta, agbd_savana, classe_c11; UInt16 = Mg/ha × 10)
  SERIES: [
    // C2: ponha aqui a coleção reexportada com a máscara corrigida (a V3 só tem as bordas)
    {id: 'C2', nome: 'C2 (30 m)', col: 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/COLLECTION_00/PANTANAL_FOREST/BAP_AGBD_C2_V4'},
    {id: 'C4', nome: 'C4 v2 (1 ha)', col: 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/COLLECTION_00/PANTANAL_FOREST/BAP_AGBD_C4_V2'}
  ],
  // classe do C11 -> banda do modelo usada no composto (acrescente 6/7 se quiser aplicar a
  // floresta/savana alagáveis, sabendo que os modelos não foram treinados nelas)
  CLASSE_BANDA: {3: 'agbd_floresta', 4: 'agbd_savana'},
  // herbáceo calibrado (bandas agb_herb, c_herb em Mg/ha × 100)
  COL_HERB: 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/COLLECTION_00/PANTANAL_GRASSLAND/BAP_AGB_HERB_V1',
  FATOR_HERB: 100,
  SERIE_INTEGRADA: 'C2',    // lenhoso usado na camada integrada: 'C4' ou 'C2' (C2 = fluxo escolhido)
  // produto de entrega: imagem multibanda (agb_carbon_<ano>), ou uma imagem por ano (<id>_<ano>),
  // ou ImageCollection com a propriedade 'ano'
  ENTREGA_FLORESTAL: 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/COLLECTION_00/BAP_ENTREGA/BAP_carbono_florestal_v1',
  ENTREGA_HERBACEO: 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/COLLECTION_00/BAP_ENTREGA/BAP_carbono_herbaceo_v1',
  INTEGRACAO: 'prevalencia',      // 'prevalencia' | 'classe' | 'classe_similar'
  JANELA: 2,                      // anos para cada lado na prevalência (2 = janela de 5 anos)
  CLASSES_LENHOSAS: [3, 4],
  CLASSES_HERB: [11, 12, 15, 33], // 33 entra porque alterna com 11/12 na unidade de inundação
  TOL_ABS: 3,                     // 'classe_similar': |lenhoso − herbáceo| ≤ max(TOL_ABS, TOL_REL × média)
  TOL_REL: 0.25,
  ANO_INI: 2013,
  ANO_FIM: 2025,
  ANO: 2018,                // ano mostrado ao abrir
  ANO_REF: 2015,            // referência para a camada de mudança
  ANO_IFN: 2018,            // ano de medição do IFN (comparação mapa × parcelas)

  // Assets vetoriais
  ASSET_IFN_GEO: 'projects/ee-arcplan-df/assets/IFN_2018_BAP_ArquivoUnico',
  TREINO_GEDI:   'projects/ee-arcplan-df/assets/treino_GEDI_BAP',

  // mapas antigos (v2, só 2018)
  PASTA_MAPAS: 'projects/ee-arcplan-df/assets/BAP_AGB',
  PREFIXO: 'BAP_AGB_',
  FATOR_SAIDA: 10,
  NODATA: 65535,
  FRACAO_C: 0.47,
  OPACIDADE: 0.85,
  MOSTRAR_GEDI: true,
  RAIO_BUSCA_IFN_M:  5000,
  RAIO_BUSCA_GEDI_M: 2500
};

// ===========================================================================
// PARTE 2 · RAMPAS
// ===========================================================================
var VIS_AREA = {min: 0, max: 150, palette: ['#ffffe5', '#d9f0a3', '#78c679', '#238443', '#004529']};
var VIS_ERR  = {min: 0, max: 60,  palette: ['#fff7bc', '#fec44f', '#d95f0e', '#993404']};
var VIS_NPP  = {min: 0, max: 2,   palette: ['#440154', '#414487', '#2a788e', '#22a884', '#7ad151', '#fde725']};
var VIS_DIF  = {min: -60, max: 60, palette: ['#b2182b', '#ef8a62', '#f7f7f7', '#67a9cf', '#2166ac']};

var C11_LEGEND = {
  3: {nome: 'Formação Florestal', cor: '#1f8d49'}, 4: {nome: 'Formação Savânica', cor: '#7dc975'},
  6: {nome: 'Floresta Alagável', cor: '#007785'}, 9: {nome: 'Silvicultura', cor: '#7a5900'},
  11: {nome: 'Campo Alagado e Área Pantanosa', cor: '#519799'},
  12: {nome: 'Formação Campestre', cor: '#86b074'}, 15: {nome: 'Pastagem', cor: '#edde8e'},
  21: {nome: 'Mosaico de Usos', cor: '#ffefc3'}, 24: {nome: 'Área Urbanizada', cor: '#d4271e'},
  25: {nome: 'Outras Áreas não Vegetadas', cor: '#db4d4f'}, 33: {nome: 'Rio, Lago e Oceano', cor: '#2532e4'},
  39: {nome: 'Soja', cor: '#f5b3c8'}, 41: {nome: 'Outras Lavouras Temporárias', cor: '#f54ca9'},
  20: {nome: 'Cana', cor: '#db7093'}, 46: {nome: 'Café', cor: '#d68fe2'}, 62: {nome: 'Algodão', cor: '#ff69b4'},
  48: {nome: 'Outras Lavouras Perenes', cor: '#e6ccff'}, 29: {nome: 'Afloramento Rochoso', cor: '#ad5100'},
  30: {nome: 'Mineração', cor: '#9c0027'}, 31: {nome: 'Aquicultura', cor: '#091077'},
  7: {nome: 'Savana Alagada', cor: '#228c70'}, 5: {nome: 'Mangue', cor: '#04381d'},
  10: {nome: 'Formação Natural não Florestal', cor: '#d6bc74'}, 13: {nome: 'Outras Formações não Florestais', cor: '#af2ab4'},
  23: {nome: 'Praia, Duna e Areal', cor: '#ffa07a'}, 35: {nome: 'Dendê', cor: '#9065d0'},
  40: {nome: 'Arroz', cor: '#c71585'}, 47: {nome: 'Citrus', cor: '#9932cc'}, 75: {nome: 'Usina Fotovoltaica', cor: '#757272'}
};
var C11_VIS = (function () {
  var pal = []; for (var i = 0; i <= 75; i++) pal.push('#000000');
  Object.keys(C11_LEGEND).forEach(function (c) { pal[parseInt(c, 10)] = C11_LEGEND[c].cor; });
  return {min: 0, max: 75, palette: pal};
})();

// ===========================================================================
// PARTE 3 · FUNÇÕES DAS SÉRIES ANUAIS
// ===========================================================================
var bap = ee.FeatureCollection(V.ASSET_BAP);
var bapGeom = bap.geometry();
var DENTRO = ee.Image().paint(bap).eq(0);
var c11All = ee.Image(V.C11);
function c11Ano(ano) { return c11All.select('classification_' + Math.min(ano, 2025)); }

function assetExists(id) {
  try { ee.data.getAsset(id); return true; } catch (e) { return false; }
}
function vazio(nome) { return ee.Image(0).selfMask().rename(nome).toFloat(); }

// anos presentes em cada coleção (uma consulta só, na abertura)
V.SERIES = V.SERIES.filter(function (s) {
  if (!assetExists(s.col)) { print('[AVISO] coleção ausente (ignorada):', s.col); return false; }
  s.anos = ee.ImageCollection(s.col).aggregate_array('ano').distinct().sort().getInfo();
  print(s.nome + ' · anos na coleção:', s.anos);
  return true;
});

function imgSerie(s, ano) {
  if (s.anos.indexOf(ano) < 0) return null;
  return ee.Image(ee.ImageCollection(s.col).filter(ee.Filter.eq('ano', ano)).first());
}
// composto: modelo da classe do pixel no C11 do próprio ano
function composto(s, ano) {
  var im = imgSerie(s, ano);
  if (!im) return vazio('agbd');
  var cl = im.select('classe_c11');
  var partes = Object.keys(V.CLASSE_BANDA).map(function (k) {
    return im.select(V.CLASSE_BANDA[k]).updateMask(cl.eq(parseInt(k, 10))).rename('agbd').toFloat();
  });
  return ee.ImageCollection(partes).mosaic().divide(V.FATOR_SAIDA).rename('agbd').toFloat();
}
function banda(s, ano, b) {
  var im = imgSerie(s, ano);
  return im ? im.select(b).divide(V.FATOR_SAIDA).rename('agbd').toFloat() : vazio('agbd');
}

// carbono campestre/pastagem pelo GPP (mesma regra do script MapBiomas: 15 × 0,50; 12 × 0,86; 11 × 0,91; 30 dias)
function carbonoHerbGPP(ano) {
  var col = ee.ImageCollection('projects/global-pasture-watch/assets/ggpp-30m/v1-1/ugpp_m')
    .filter(ee.Filter.eq('system:index', String(ano)));
  var gpp0 = ee.Image(ee.Algorithms.If(col.size().gt(0), col.first(), ee.Image(0).selfMask())).select(0);
  var gpp = gpp0.updateMask(gpp0.gte(0)).multiply(0.01);
  var c = c11Ano(ano);
  var fator = ee.Image(0).where(c.eq(15), 0.50).where(c.eq(12), 0.86).where(c.eq(11), 0.91).selfMask();
  return gpp.multiply(fator).multiply(30 / 365).rename('c');
}

function landsatAno(ano) {
  var col = ee.ImageCollection('LANDSAT/LC08/C02/T1_L2')
    .merge(ee.ImageCollection('LANDSAT/LC09/C02/T1_L2'))
    .filterBounds(bapGeom).filterDate(ano + '-07-01', ano + '-10-01');
  return col.map(function (im) {
    var qa = im.select('QA_PIXEL');
    var ok = qa.bitwiseAnd(1 << 3).eq(0).and(qa.bitwiseAnd(1 << 4).eq(0)).and(qa.bitwiseAnd(1 << 2).eq(0));
    return im.select(['SR_B4', 'SR_B3', 'SR_B2', 'SR_B5', 'SR_B6'], ['R', 'G', 'B', 'NIR', 'SWIR1'])
      .multiply(0.0000275).add(-0.2).updateMask(ok);
  }).median().updateMask(DENTRO);
}

var TEM_HERB = assetExists(V.COL_HERB);
var anosHerb = TEM_HERB ? ee.ImageCollection(V.COL_HERB).aggregate_array('ano').distinct().sort().getInfo() : [];
if (!TEM_HERB) print('[AVISO] coleção herbácea ausente (rode BAP_herbaceo_anual.js):', V.COL_HERB);
else print('Herbáceo · anos na coleção:', anosHerb);
var bandasHerb = TEM_HERB ? ee.Image(ee.ImageCollection(V.COL_HERB).first()).bandNames().getInfo() : [];
function herb(ano, b) {
  if (anosHerb.indexOf(ano) < 0) return vazio(b);
  return ee.Image(ee.ImageCollection(V.COL_HERB).filter(ee.Filter.eq('ano', ano)).first())
    .select(b).divide(V.FATOR_HERB).rename(b).toFloat();
}
// integrada: lenhoso onde o C11 é floresta/savana, herbáceo onde é 11/12/15
// ---- integração lenhoso + herbáceo
function contaClasses(ano) {           // anos em floresta, savana e herbáceo na janela
  var a0 = Math.max(V.ANO_INI, ano - V.JANELA), a1 = Math.min(Math.min(V.ANO_FIM, 2025), ano + V.JANELA);
  var nF = ee.Image(0), nS = ee.Image(0), nH = ee.Image(0);
  for (var a = a0; a <= a1; a++) {
    var c = c11Ano(a);
    nF = nF.add(c.eq(3)); nS = nS.add(c.eq(4));
    var h = ee.Image(0); V.CLASSES_HERB.forEach(function (k) { h = h.or(c.eq(k)); });
    nH = nH.add(h);
  }
  return {nF: nF, nS: nS, nH: nH};
}
// lenhoso do pixel: floresta e savana ponderados pelos anos em cada classe (na janela)
function lenhosoPix(ano, n, s) {
  s = s || SC_INT();
  if (!s) return vazio('agbd');
  var F = banda(s, ano, 'agbd_floresta').unmask(0), S = banda(s, ano, 'agbd_savana').unmask(0);
  var nL = n.nF.add(n.nS);
  var w3 = n.nF.divide(nL.max(1));          // fração dos anos lenhosos que foram floresta
  // sem floresta/savana na janela: usa o modelo de savana (só pesa no modo 'classe_similar')
  var W = F.multiply(w3).add(S.multiply(ee.Image(1).subtract(w3)));
  return W.where(nL.eq(0), S).rename('agbd').toFloat();
}
function herbPix(ano) {
  if (!TEM_HERB) return carbonoHerbGPP(ano).divide(V.FRACAO_C).rename('agbd');
  var bs = ['agb_herb_area', 'agb_herb_final'].filter(function (b) { return bandasHerb.indexOf(b) >= 0; });
  if (!bs.length) bs = ['agb_herb'];
  return ee.ImageCollection(bs.map(function (b) { return herb(ano, b).rename('agbd').toFloat(); })).mosaic().rename('agbd');
}
function pesoLenhoso(ano) {
  var n = contaClasses(ano), nL = n.nF.add(n.nS), tot = nL.add(n.nH);
  return nL.divide(tot).updateMask(tot.gt(0)).rename('w');
}
function integrada(ano, s) {
  var n = contaClasses(ano);
  var W = lenhosoPix(ano, n, s), H = herbPix(ano).unmask(0);
  var c = c11Ano(ano);
  var lenAno = ee.Image(0), herAno = ee.Image(0);
  V.CLASSES_LENHOSAS.forEach(function (k) { lenAno = lenAno.or(c.eq(k)); });
  V.CLASSES_HERB.forEach(function (k) { herAno = herAno.or(c.eq(k)); });
  var out;
  if (V.INTEGRACAO === 'prevalencia') {
    var w = pesoLenhoso(ano);
    out = W.multiply(w).add(H.multiply(ee.Image(1).subtract(w)));
  } else {
    out = W.updateMask(lenAno).unmask(H.updateMask(herAno));
    if (V.INTEGRACAO === 'classe_similar') {
      var media = W.add(H).divide(2);
      var tol = media.multiply(V.TOL_REL).max(V.TOL_ABS);
      out = out.where(W.subtract(H).abs().lte(tol).and(lenAno.or(herAno)), media);
    }
  }
  return out.rename('agbd').toFloat();
}
function SC_INT() { var r = V.SERIES.filter(function (s) { return s.id === V.SERIE_INTEGRADA; }); return r.length ? r[0] : V.SERIES[0]; }

// ===========================================================================
// PARTE 4 · REGISTRY DE CAMADAS (dinâmicas = dependem do ano)
// ===========================================================================
var LAYERS = [];
var SC = {}; V.SERIES.forEach(function (s) { SC[s.id] = s; });

V.SERIES.forEach(function (s, i) {
  LAYERS.push({id: 'agbd_' + s.id, grupo: 'agbd', nome: 'AGBD ' + s.nome + ' · composto', unit: 'Mg/ha',
    vis: VIS_AREA, on: false, ano: function (a) { return composto(s, a); }});
  LAYERS.push({id: 'flo_' + s.id, grupo: 'agbd', nome: s.nome + ' · modelo floresta (sem máscara)', unit: 'Mg/ha',
    vis: VIS_AREA, on: false, ano: function (a) { return banda(s, a, 'agbd_floresta'); }});
  LAYERS.push({id: 'sav_' + s.id, grupo: 'agbd', nome: s.nome + ' · modelo savana (sem máscara)', unit: 'Mg/ha',
    vis: VIS_AREA, on: false, ano: function (a) { return banda(s, a, 'agbd_savana'); }});
  LAYERS.push({id: 'mud_' + s.id, grupo: 'mudanca', nome: s.nome + ' · ano − ' + V.ANO_REF, unit: 'Mg/ha',
    vis: VIS_DIF, on: false, ano: function (a) { return composto(s, a).subtract(composto(s, V.ANO_REF)); }});
});
if (SC.C2 && SC.C4) {
  LAYERS.push({id: 'dif_C4_C2', grupo: 'mudanca', nome: 'Diferença C4 − C2 (ano)', unit: 'Mg/ha', vis: VIS_DIF,
    on: false, ano: function (a) { return composto(SC.C4, a).subtract(composto(SC.C2, a)); }});
}
LAYERS.push({id: 'c_campestre_gpp', grupo: 'carbono', nome: 'Carbono campestre/pastagem (GPP original 30 d, ano)',
  unit: 'Mg C/ha', vis: VIS_NPP, on: false, ano: carbonoHerbGPP});
var VIS_HERB = {min: 0, max: 6, palette: ['#f7fcb9', '#addd8e', '#41ab5d', '#006837']};
if (TEM_HERB) {
  LAYERS.push({id: 'agb_herb', grupo: 'integrada', nome: 'AGB herbácea calibrada BAP (11/12/15)', unit: 'Mg/ha',
    vis: VIS_HERB, on: false, ano: function (a) { return herb(a, 'agb_herb'); }});
  if (bandasHerb.indexOf('agb_herb_final') >= 0) {
    LAYERS.push({id: 'agb_herb_final', grupo: 'integrada', nome: 'AGB herbácea final (unidade de inundação + classes)',
      unit: 'Mg/ha', vis: VIS_HERB, on: false, ano: function (a) { return herb(a, 'agb_herb_final'); }});
  }
  if (bandasHerb.indexOf('agb_herb_area') >= 0) {
    LAYERS.push({id: 'agb_herb_area', grupo: 'integrada', nome: 'AGB herbácea · área toda (sem máscara de classe)',
      unit: 'Mg/ha', vis: VIS_HERB, on: false, ano: function (a) { return herb(a, 'agb_herb_area'); }});
  }
  // ★ camadas de análise: ficam no topo da lista de camadas e no painel "Análise"
  V.SERIES.slice().reverse().forEach(function (s) {
    LAYERS.push({id: 'int_' + s.id, grupo: 'analise', nome: '★ AGB INTEGRADA · ' + s.nome + ' + herbáceo',
      unit: 'Mg/ha', vis: VIS_AREA, on: s.id === V.SERIE_INTEGRADA, ano: function (a) { return integrada(a, s); }});
  });
  if (SC.C2 && SC.C4) {
    LAYERS.push({id: 'dif_int', grupo: 'analise', nome: '★ Diferença integrada C4 − C2', unit: 'Mg/ha', vis: VIS_DIF,
      on: false, ano: function (a) { return integrada(a, SC.C4).subtract(integrada(a, SC.C2)); }});
  }
  LAYERS.push({id: 'peso_len', grupo: 'analise', nome: '★ Peso lenhoso (prevalência ±' + V.JANELA + ' anos; 0 herbáceo · 1 lenhoso)',
    unit: '0–1', vis: {min: 0, max: 1, palette: ['#e0a030', '#f7f7f7', '#1a9850']}, on: false, ano: pesoLenhoso});
  LAYERS.push({id: 'mistura', grupo: 'analise', nome: '★ Zona de mistura (pixel alterna lenhoso/herbáceo)',
    unit: 'peso', vis: {min: 0, max: 1, palette: ['#fde0dd', '#c51b8a']}, on: false,
    ano: function (a) { var w = pesoLenhoso(a); return w.updateMask(w.gt(0).and(w.lt(1))); }});
  V.SERIES.slice().reverse().forEach(function (s) {
    LAYERS.push({id: 'cint_' + s.id, grupo: 'analise', nome: '★ Carbono integrado · ' + s.nome + ' (× ' + V.FRACAO_C + ')',
      unit: 'Mg C/ha ', vis: {min: 0, max: 70, palette: VIS_AREA.palette}, on: false,
      ano: function (a) { return integrada(a, s).multiply(V.FRACAO_C); }});
    LAYERS.push({id: 'len_' + s.id, grupo: 'integrada', nome: 'Lenhoso do pixel · ' + s.nome + ' (sem máscara)',
      unit: 'Mg/ha', vis: VIS_AREA, on: false, ano: function (a) { return lenhosoPix(a, contaClasses(a), s); }});
  });
}

// ---- produto de entrega
function tipoEntrega(id) {
  var t = null;
  // o tipo vem como 'IMAGE' ou 'Image' (formato antigo), 'IMAGE_COLLECTION' ou 'ImageCollection'
  try { t = String(ee.data.getAsset(id).type).toUpperCase().replace('_', ''); } catch (e) {
    try { ee.data.getAsset(id + '_' + V.ANO); t = 'POR_ANO'; } catch (e2) { t = null; }
  }
  if (!t) print('[AVISO] produto de entrega não encontrado:', id);
  return t;
}
var TIPO_FLO = tipoEntrega(V.ENTREGA_FLORESTAL), TIPO_HER = tipoEntrega(V.ENTREGA_HERBACEO);
function entrega(id, tipo, ano) {
  var b = 'agb_carbon_' + ano;
  if (!tipo) return vazio('c');
  if (tipo === 'IMAGE') return ee.Image(id).select(b).rename('c').toFloat();
  if (tipo !== 'IMAGECOLLECTION') return vazio('c');
  if (tipo === 'POR_ANO') return ee.Image(id + '_' + ano).select(0).rename('c').toFloat();
  var col = ee.ImageCollection(id).filter(ee.Filter.eq('ano', ano));
  return ee.Image(ee.Algorithms.If(col.size().gt(0), col.first(), ee.Image(0).selfMask())).select(0).rename('c').toFloat();
}
function entFlo(a) { return entrega(V.ENTREGA_FLORESTAL, TIPO_FLO, a); }
function entHer(a) { return entrega(V.ENTREGA_HERBACEO, TIPO_HER, a); }
function entTot(a) {
  var f = entFlo(a), h = entHer(a);
  return f.unmask(0).add(h.unmask(0)).updateMask(f.mask().or(h.mask())).rename('c');
}
var VIS_CENT = {min: 0, max: 60, palette: ['#ffffe5', '#d9f0a3', '#78c679', '#238443', '#004529']};
var VIS_CHER = {min: 0, max: 2, palette: ['#fff7bc', '#fec44f', '#addd8e', '#31a354']};
if (TIPO_FLO || TIPO_HER) {
  LAYERS.push({id: 'ent_total', grupo: 'entrega', nome: '◆ ENTREGA · carbono total (florestal + herbáceo)', unit: 't C/ha',
    vis: VIS_CENT, on: true, ano: entTot});
  if (TIPO_FLO) LAYERS.push({id: 'ent_flo', grupo: 'entrega', nome: '◆ ENTREGA · carbono florestal', unit: 't C/ha ',
    vis: VIS_CENT, on: false, ano: entFlo});
  if (TIPO_HER) LAYERS.push({id: 'ent_her', grupo: 'entrega', nome: '◆ ENTREGA · carbono herbáceo', unit: 't C/ha',
    vis: VIS_CHER, on: false, ano: entHer});
}

// estáticas
var HERB_IDS = ['projects/mapbiomas-brazil/assets/CARBON/MAPPING/HERBACEAS/cerrado_carbono_UMIDA_2025',
                'projects/mapbiomas-brazil/assets/CARBON/MAPPING/HERBACEAS/pantanal_carbono_UMIDA_2025'];
function bandaCampo(id) {
  var im = ee.Image(id);
  return ee.Image(ee.Algorithms.If(im.bandNames().contains('carbono_campo'),
    im.select('carbono_campo'), im.select(0))).rename('c').toFloat();
}
LAYERS.push({id: 'c_herbaceas', grupo: 'carbono', nome: 'Herbáceas MapBiomas 2025 (Cerrado + Pantanal)',
  unit: 'Mg C/ha', vis: VIS_NPP, check: HERB_IDS, img: ee.ImageCollection(HERB_IDS.map(bandaCampo)).mosaic(), on: false});

[['C1', 'C1 · B calibrado com o IFN'], ['B', 'B · só GEDI'], ['A', 'A · só IFN'], ['C2', 'C2 · IFN + B']].forEach(function (f) {
  LAYERS.push({id: 'v2_' + f[0], grupo: 'v2', nome: 'v2 2018 · ' + f[1], unit: 'Mg/ha', vis: VIS_AREA,
    asset: V.PASTA_MAPAS + '/' + V.PREFIXO + f[0] + '_classe_2018', band: 0,
    escala: V.FATOR_SAIDA, nodata: V.NODATA, on: false});
});

var FOREST_BASE = 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/COLLECTION_00/PANTANAL_FOREST';
var GRASS_BASE  = 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/COLLECTION_00/PANTANAL_GRASSLAND';
var REF_ROOT    = 'projects/ee-ipam/assets/CCAL/DATASETS/Biomass_ref_maps';
LAYERS.push({id: 'ref_ifneba', grupo: 'ref', nome: 'AGB IFN+EBA (2024)', unit: 'Mg/ha', vis: VIS_AREA,
  col: 'projects/ee-redd-brazil/assets/AGB_IFNEBA_ic_v1', yearProp: 'ano', year: 2024, band: 'AGB_Mg_ha'});
LAYERS.push({id: 'ref_ifneba_ic', grupo: 'ref', nome: 'AGB IFN+EBA · ±IC90 (2024)', unit: 'Mg/ha', vis: VIS_ERR,
  col: 'projects/ee-redd-brazil/assets/AGB_IFNEBA_ic_v1', yearProp: 'ano', year: 2024, band: 'meia_largura'});
LAYERS.push({id: 'ref_pantanal_v08_ifn', grupo: 'ref', nome: 'Pantanal Forest v08 IFN (2023)', unit: 'Mg/ha',
  vis: VIS_AREA, col: FOREST_BASE + '/V08_IFN/PREDICTIONS/COL', year: 2023, band: 'prediction_2023'});
LAYERS.push({id: 'ref_pantanal_v08_gedi', grupo: 'ref', nome: 'Pantanal Forest v08 GEDI (2023)', unit: 'Mg/ha',
  vis: VIS_AREA, col: FOREST_BASE + '/V08_GEDI/PREDICTIONS/COL', year: 2023, band: 'prediction_2023'});
LAYERS.push({id: 'ref_cerrado_vbeta1', grupo: 'ref', nome: 'Cerrado Florestal vbeta1 (2020)', unit: 'Mg/ha',
  vis: VIS_AREA, asset: 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/Cerrado/mapa_biomassa_vbeta1/' +
  'mosaico_final_agb_2020_vbeta1_1', band: 'b1'});
LAYERS.push({id: 'ref_zimbres', grupo: 'ref', nome: 'Zimbres 2021 · AGB Cerrado', unit: 'Mg/ha', vis: VIS_AREA,
  asset: REF_ROOT + '/Zimbres_2021_AGB_NVmasked_RF_cog-v1', band: 'b1'});
LAYERS.push({id: 'ref_grass_v01', grupo: 'ref', nome: 'Pantanal Campestre v01 biomassa (2023)', unit: 'Mg/ha',
  vis: VIS_AREA, asset: GRASS_BASE + '/V01/BIOMASS/grassland_biomass_annual_v01_2023', band: 'biomass_annual'});
LAYERS.push({id: 'ref_mb_pastagem', grupo: 'ref', nome: 'MapBiomas Pastagem · biomassa (2023)', unit: 'Mg/ha',
  vis: VIS_AREA, asset: 'projects/mapbiomas-public/assets/brazil/lulc/collection11/' +
  'mapbiomas_brazil_collection11_pasture_biomass_v1', band: 'biomass_2023'});

LAYERS.push({id: 'aux_c11', grupo: 'aux', nome: 'MapBiomas C11 (ano)', unit: '', vis: C11_VIS,
  lulc: true, on: false, ano: c11Ano});

// ===========================================================================
// PARTE 5 · ENGINE
// ===========================================================================
function buildStatic(l) {
  var img;
  var placeholder = ee.Image(0).rename((typeof l.band === 'string') ? l.band : 'b1').selfMask();
  if (l.img) {
    img = l.img;
  } else if (l.col) {
    var c = ee.ImageCollection(l.col), p = l.yearProp || 'year';
    var f = c.filter(ee.Filter.or(ee.Filter.eq(p, l.year), ee.Filter.eq(p, String(l.year)),
                                  ee.Filter.eq('ano', l.year), ee.Filter.eq('ano', String(l.year))));
    img = ee.Image(ee.Algorithms.If(f.size().gt(0), f.mosaic(),
            ee.Algorithms.If(c.size().gt(0), c.first(), placeholder)));
  } else {
    img = ee.Image(l.asset);
  }
  var bAlvo = (typeof l.band === 'string' || typeof l.band === 'number') ? l.band : 0;
  img = ee.Image(ee.Algorithms.If(img.bandNames().contains(String(bAlvo)), img.select([bAlvo]), img.select([0])));
  if (l.nodata !== undefined) img = img.updateMask(img.neq(l.nodata));
  if (l.escala) img = img.divide(l.escala);
  return img;
}
function build(l, ano) {
  var img = l.ano ? l.ano(ano) : buildStatic(l);
  return ee.Image(img).select([0]).rename(l.id).updateMask(DENTRO);
}

var available = LAYERS.filter(function (l) {
  if (l.ano && !l.check) return true;
  var alvos = l.check || (l.img ? [] : [l.col || l.asset]);
  var ok = alvos.every(assetExists);
  if (!ok) print('[AVISO] camada ausente (ignorada):', l.nome, '→', alvos.join(', '));
  return ok;
});

var ANO = V.ANO;
var IMG = {};
available.forEach(function (l) { IMG[l.id] = build(l, ANO); });

// ===========================================================================
// PARTE 6 · MAPA E VETORES (IFN E GEDI)
// ===========================================================================
Map.setOptions('SATELLITE');
Map.centerObject(bap, 7);

// ordem da lista: ★ análise primeiro, depois o resto; Landsat no fim
var ORDEM_GRUPO = {entrega: 0, analise: 1, integrada: 2, agbd: 3, mudanca: 4, carbono: 5, aux: 6, v2: 7, ref: 8};
available.sort(function (a, b) { return (a.grupo in ORDEM_GRUPO ? ORDEM_GRUPO[a.grupo] : 9) - (b.grupo in ORDEM_GRUPO ? ORDEM_GRUPO[b.grupo] : 9); });
// a integrada ligada por padrão some quando há entrega (a entrega abre ligada)
if (TIPO_FLO || TIPO_HER) available.forEach(function (l) { if (l.grupo === 'analise') l.on = false; });
var LAYER_OBJ = {};
function rotuloCamada(l) { return l.nome + (l.unit ? ' (' + l.unit + ')' : '') + (l.ano ? ' · ' + ANO : ''); }
available.forEach(function (l) {
  var lyr = ui.Map.Layer(IMG[l.id], l.vis, rotuloCamada(l), !!l.on, l.lulc ? 1 : (l.grupo === 'analise' ? 1 : V.OPACIDADE));
  Map.layers().add(lyr);
  LAYER_OBJ[l.id] = lyr;
});
var lyrLs1 = ui.Map.Layer(landsatAno(ANO), {bands: ['R', 'G', 'B'], min: 0.01, max: 0.16, gamma: 1.2},
  'Landsat 8/9 · seca, cor verdadeira (ano)', false);
var lyrLs2 = ui.Map.Layer(landsatAno(ANO), {bands: ['SWIR1', 'NIR', 'R'], min: 0.02, max: 0.40},
  'Landsat 8/9 · SWIR/NIR/R (ano)', false);
Map.layers().add(lyrLs1); Map.layers().add(lyrLs2);
Map.addLayer(bap.style({color: 'ffffff', fillColor: '00000000', width: 1.5}), {}, 'BAP');

var ifnRaw = ee.FeatureCollection(V.ASSET_IFN_GEO);
var ifn = ifnRaw.map(function (f) {
  var yVal = ee.Algorithms.If(f.get('y'), f.get('y'), ee.Algorithms.If(f.get('AGB_Mg_ha'), f.get('AGB_Mg_ha'), 0));
  var clVal = ee.Algorithms.If(f.get('classe'), f.get('classe'),
              ee.Algorithms.If(f.get('classe_predominante'), f.get('classe_predominante'), 0));
  return ee.Feature(f.geometry().centroid(1), f.toDictionary()).set({y: ee.Number(yVal), classe: ee.Number(clVal)});
});

// treino GEDI: se X e Y vieram trocados no upload (lon > lat na BAP é impossível), troca
var gediRaw = ee.FeatureCollection(V.TREINO_GEDI);
var gedi = gediRaw.map(function (f) {
  var nomes = f.propertyNames();
  var yVal = ee.Algorithms.If(nomes.contains('y'), f.get('y'), ee.Algorithms.If(nomes.contains('agbd'), f.get('agbd'), 0));
  var clVal = ee.Algorithms.If(nomes.contains('classe'), f.get('classe'), 0);
  var xy = ee.List(f.geometry().coordinates());
  var x = ee.Number(xy.get(0)), y = ee.Number(xy.get(1));
  var geo = ee.Algorithms.If(x.gt(y), ee.Geometry.Point([y, x]), f.geometry());
  return ee.Feature(ee.Geometry(geo), f.toDictionary()).set({y: ee.Number(yVal), classe: ee.Number(clVal)});
});

function filtroClasse(val) { return ee.Filter.or(ee.Filter.eq('classe', val), ee.Filter.eq('classe', String(val))); }
var filtroNao3e4 = ee.Filter.inList('classe', [3, 4, '3', '4']).not();

if (V.MOSTRAR_GEDI) {
  Map.addLayer(gedi.filter(filtroClasse(3)).style({color: '003366', fillColor: '00e5ff', pointSize: 4, width: 1}), {},
    'GEDI treino · Floresta (3)', false);
  Map.addLayer(gedi.filter(filtroClasse(4)).style({color: '662200', fillColor: 'ffaa00', pointSize: 4, width: 1}), {},
    'GEDI treino · Savana (4)', false);
}
Map.addLayer(ifn.filter(filtroClasse(3)).style({color: 'ffffff', fillColor: '08519c', pointSize: 8, pointShape: 'circle', width: 1.5}),
  {}, 'IFN · Floresta (3)', true);
Map.addLayer(ifn.filter(filtroClasse(4)).style({color: 'ffffff', fillColor: 'd94701', pointSize: 8, pointShape: 'circle', width: 1.5}),
  {}, 'IFN · Savana (4)', true);
Map.addLayer(ifn.filter(filtroNao3e4).style({color: 'ffffff', fillColor: '54278f', pointSize: 6, pointShape: 'diamond', width: 1}),
  {}, 'IFN · Outras classes', false);

// ===========================================================================
// PARTE 7 · PAINEL LATERAL
// ===========================================================================
var painel = ui.Panel({style: {width: '370px', padding: '6px'}});
ui.root.insert(0, painel);
var titulo = ui.Label('BAP · AGBD ' + ANO, {fontWeight: 'bold', fontSize: '17px'});
painel.add(titulo);
painel.add(ui.Label('Composto = modelo da classe do pixel no C11 do mesmo ano. Clique no mapa para a série no ponto.',
  {fontSize: '11px', color: '#555'}));

function sec(t) { return ui.Label(t, {fontWeight: 'bold', fontSize: '13px', margin: '10px 0 3px 0'}); }

// --- seletor de ano
painel.add(sec('Ano'));
function trocaAno(a) {
  ANO = a;
  titulo.setValue('BAP · AGBD ' + ANO);
  available.forEach(function (l) {
    if (!l.ano) return;
    IMG[l.id] = build(l, ANO);
    LAYER_OBJ[l.id].setEeObject(IMG[l.id]);
    LAYER_OBJ[l.id].setName(rotuloCamada(l));
  });
  var ls = landsatAno(ANO);
  lyrLs1.setEeObject(ls); lyrLs2.setEeObject(ls);
}
var sliderAno = ui.Slider({min: V.ANO_INI, max: V.ANO_FIM, value: V.ANO, step: 1, style: {stretch: 'horizontal'}});
sliderAno.onSlide(function (v) { trocaAno(v); });
painel.add(sliderAno);
var ref = V.SERIES.map(function (s) { return s.id + ': ' + s.anos[0] + '–' + s.anos[s.anos.length - 1] + ' (' + s.anos.length + ' anos)'; });
painel.add(ui.Label('Disponível · ' + ref.join(' · '), {fontSize: '10px', color: '#777'}));

// --- ◆ painel da entrega
if (TIPO_FLO || TIPO_HER) {
  var boxEnt = ui.Panel({style: {border: '2px solid #08519c', padding: '4px', margin: '6px 0', backgroundColor: '#eef4fb'}});
  boxEnt.add(ui.Label('◆ PRODUTO DE ENTREGA (t C/ha, 30 m)', {fontWeight: 'bold', fontSize: '14px', color: '#08306b', backgroundColor: '#eef4fb'}));
  boxEnt.add(ui.Label('florestal + herbáceo = carbono do pixel · ' + (TIPO_FLO || TIPO_HER), {fontSize: '10px', color: '#555', backgroundColor: '#eef4fb'}));
  available.filter(function (l) { return l.grupo === 'entrega'; }).forEach(function (l) {
    boxEnt.add(ui.Checkbox({label: l.nome.replace('◆ ENTREGA · ', ''), value: !!l.on, style: {fontSize: '11px', backgroundColor: '#eef4fb'},
      onChange: function (v) { LAYER_OBJ[l.id].setShown(v); }}));
  });
  painel.add(boxEnt);
}

// --- ★ painel de análise: liga/desliga rápido as camadas principais
var boxAnalise = ui.Panel({style: {border: '2px solid #238443', padding: '4px', margin: '6px 0', backgroundColor: '#f3faf3'}});
boxAnalise.add(ui.Label('★ ANÁLISE INTEGRADA', {fontWeight: 'bold', fontSize: '14px', color: '#006837', backgroundColor: '#f3faf3'}));
boxAnalise.add(ui.Label('Modo: ' + V.INTEGRACAO + ' · janela ±' + V.JANELA + ' anos', {fontSize: '10px', color: '#555', backgroundColor: '#f3faf3'}));
available.filter(function (l) { return l.grupo === 'analise'; }).forEach(function (l) {
  boxAnalise.add(ui.Checkbox({label: l.nome.replace('★ ', ''), value: !!l.on, style: {fontSize: '11px', backgroundColor: '#f3faf3'},
    onChange: function (v) { LAYER_OBJ[l.id].setShown(v); }}));
});
painel.add(boxAnalise);

painel.add(sec('Comparar pontos'));
painel.add(ui.Checkbox({label: 'ligar: cada clique adiciona um ponto ao gráfico (desliga o inspector)', value: false,
  style: {fontSize: '11px'}, onChange: function (v) {
    COMPARAR = v; painelComp.style().set('shown', v); if (v) atualizaComparacao();
  }}));
painel.add(sec('Opacidade'));
painel.add(ui.Slider({min: 0, max: 1, value: V.OPACIDADE, step: 0.05, style: {stretch: 'horizontal'},
  onChange: function (v) {
    available.forEach(function (l) { if (!l.lulc) LAYER_OBJ[l.id].setOpacity(v); });
  }}));

// --- legendas (uma por rampa, com min/max editáveis)
painel.add(sec('Legendas'));
function chaveRampa(l) { return [l.unit, l.vis.min, l.vis.max, l.vis.palette.join(',')].join('|'); }
var rampas = {}, ordem = [];
available.forEach(function (l) {
  if (l.lulc) return;
  var k = chaveRampa(l);
  if (!rampas[k]) { rampas[k] = {vis: l.vis, unit: l.unit, ids: [], nomes: []}; ordem.push(k); }
  rampas[k].ids.push(l.id); rampas[k].nomes.push(l.nome);
});
function barra(r) {
  var p = ui.Panel({style: {margin: '2px 0', padding: '3px', backgroundColor: '#fafafa', border: '1px solid #eee'}});
  var tit = r.nomes[0] + (r.nomes.length > 1 ? '  (+' + (r.nomes.length - 1) + ')' : '');
  p.add(ui.Label(tit, {fontSize: '11px', fontWeight: 'bold', margin: '0 0 1px 0'}));
  var lo = r.vis.min, hi = r.vis.max;
  p.add(ui.Thumbnail({image: ee.Image.pixelLonLat().select(0).multiply((hi - lo) / 100).add(lo)
      .visualize({min: lo, max: hi, palette: r.vis.palette}),
    params: {bbox: [0, 0, 100, 8], dimensions: '220x14'}, style: {stretch: 'horizontal', margin: '0'}}));
  var atual = {min: lo, max: hi};
  function aplica() {
    r.ids.forEach(function (id) { LAYER_OBJ[id].setVisParams({min: atual.min, max: atual.max, palette: r.vis.palette}); });
  }
  function caixa(v, quem) {
    return ui.Textbox({value: String(v), style: {width: '52px', fontSize: '10px', margin: '0'},
      onChange: function (t) { var n = parseFloat(t); atual[quem] = isNaN(n) ? r.vis[quem] : n; aplica(); }});
  }
  p.add(ui.Panel([caixa(lo, 'min'), ui.Label(r.unit, {stretch: 'horizontal', textAlign: 'center',
    fontSize: '10px', fontWeight: 'bold', margin: '4px 0 0 0'}), caixa(hi, 'max')], ui.Panel.Layout.flow('horizontal')));
  return p;
}
ordem.forEach(function (k) { painel.add(barra(rampas[k])); });

// --- mapa × IFN (sempre no ano do IFN)
painel.add(sec('Mapa × parcelas do IFN (' + V.ANO_IFN + ')'));
var OPC_COMP = {};
V.SERIES.forEach(function (s) { OPC_COMP[s.nome] = function () { return composto(s, V.ANO_IFN); }; });
available.filter(function (l) { return l.grupo === 'v2'; }).forEach(function (l) {
  OPC_COMP[l.nome] = function () { return IMG[l.id]; };
});
var selF = ui.Select({items: Object.keys(OPC_COMP), value: Object.keys(OPC_COMP)[0], style: {stretch: 'horizontal'}});
var saidaComp = ui.Panel();
painel.add(selF); painel.add(saidaComp);

function compara(k) {
  saidaComp.clear();
  if (!k || !OPC_COMP[k]) return;
  saidaComp.add(ui.Label('calculando…', {fontSize: '11px'}));
  var am = ee.Image(OPC_COMP[k]()).select([0]).rename('mapa').sampleRegions({
    collection: ifn, properties: ['y', 'classe'], scale: 30, geometries: false
  }).map(function (f) {
    var e = ee.Number(f.get('mapa')).subtract(f.get('y'));
    var cl = ee.Number(f.get('classe'));
    return f.set({e: e, e2: e.pow(2), nome: ee.Algorithms.If(cl.eq(3), 'Floresta', ee.Algorithms.If(cl.eq(4), 'Savana', 'Outra'))});
  });
  ee.Dictionary.fromLists(['Floresta', 'Savana'], [3, 4].map(function (c) {
    var s = am.filter(filtroClasse(c));
    return ee.Dictionary({n: s.size(),
      rmse: ee.Number(ee.Algorithms.If(s.size().gt(0), ee.Number(s.aggregate_mean('e2')).sqrt(), 0)),
      vies: ee.Number(ee.Algorithms.If(s.size().gt(0), s.aggregate_mean('e'), 0))});
  })).evaluate(function (r, erro) {
    saidaComp.clear();
    if (erro) { saidaComp.add(ui.Label('Erro: ' + erro, {fontSize: '11px', color: '#b2182b'})); return; }
    ['Floresta', 'Savana'].forEach(function (nm) {
      var x = r && r[nm];
      if (x && x.n > 0) saidaComp.add(ui.Label(nm + ': n ' + x.n + ' · RMSE ' + Number(x.rmse).toFixed(1) +
        ' · viés ' + Number(x.vies).toFixed(1) + ' Mg/ha', {fontSize: '11px', margin: '1px 0'}));
    });
    saidaComp.add(ui.Label('Subunidades do IFN; o composto só tem valor onde o C11 é floresta/savana.',
      {fontSize: '10px', color: '#777'}));
    saidaComp.add(ui.Chart.feature.groups(am, 'y', 'mapa', 'nome').setChartType('ScatterChart').setOptions({
      title: k + ' × IFN (Mg/ha)', pointSize: 4, colors: ['2a78d6', 'e0662f', '756bb1'],
      hAxis: {title: 'IFN (Mg/ha)', viewWindow: {min: 0, max: 250}},
      vAxis: {title: 'Mapa (Mg/ha)', viewWindow: {min: 0, max: 250}}, legend: {position: 'bottom'}}));
  });
}
selF.onChange(compara);
compara(selF.getValue());

// ===========================================================================
// PARTE 8 · INSPECTOR (valores do ano + série no ponto)
// ===========================================================================
var GRUPOS = [['entrega', '◆ Produto de entrega (t C/ha)'], ['analise', '★ Análise integrada'], ['integrada', 'Componentes · lenhoso do pixel e herbáceo'], ['agbd', 'AGBD lenhoso · séries anuais (Mg/ha)'], ['mudanca', 'Mudança / diferença (Mg/ha)'],
              ['carbono', 'Carbono herbáceo (Mg C/ha)'], ['v2', 'v2 · 2018 (Mg/ha)'], ['ref', 'Referências']];
var insp = ui.Panel({style: {position: 'top-right', width: '360px', maxHeight: '620px', padding: '8px',
  backgroundColor: '#ffffffee', border: '1px solid #b0b0b0'}});
insp.add(ui.Label('INSPECTOR · clique no mapa', {fontSize: '12px', fontWeight: 'bold'}));
Map.add(insp);
Map.style().set('cursor', 'crosshair');

var seq = 0, marcador = null;
function fmtV(v, un) {
  if (v === null || v === undefined) return 'sem dado';
  return (Math.round(v * 100) / 100).toString() + (un ? ' ' + un : '');
}
function lerPixel(l, pt, meu, rotulo) {
  IMG[l.id].reduceRegion({reducer: ee.Reducer.first(), geometry: pt, scale: 30, maxPixels: 1e9})
    .evaluate(function (r, erro) {
      if (meu !== seq) return;
      if (erro) { rotulo.setValue('· ' + l.nome + ': ERRO'); rotulo.style().set('color', '#b2182b'); return; }
      var val = r ? r[l.id] : null;
      if (l.lulc) {
        rotulo.setValue('C11 ' + ANO + ': ' + (val === null || val === undefined ? 'sem dado' :
          val + ' · ' + (C11_LEGEND[val] ? C11_LEGEND[val].nome : '')));
        return;
      }
      var txt = fmtV(val, l.unit);
      if (l.unit === 'Mg C/ha' && val !== null && val !== undefined && l.id !== 'c_int') txt += '  (≈ ' + fmtV(val / V.FRACAO_C, 'Mg/ha') + ')';
      rotulo.setValue('· ' + l.nome + ': ' + txt);
    });
}
function buscarPontoMaisProximo(fc, pt, raioM, rotulo, prefixo, cor) {
  rotulo.setValue(prefixo + ': buscando…');
  fc.filterBounds(pt.buffer(raioM)).map(function (f) { return f.set('distancia_m', f.geometry().distance(pt)); })
    .sort('distancia_m').first().evaluate(function (feat, erro) {
      if (erro || !feat || !feat.properties) {
        rotulo.setValue(prefixo + ': nenhum a < ' + (raioM >= 1000 ? (raioM / 1000) + ' km' : raioM + ' m'));
        rotulo.style().set('color', '#888'); return;
      }
      var p = feat.properties, d = Math.round(p.distancia_m);
      var yVal = p.y !== undefined ? Number(p.y).toFixed(1) : (p.agbd !== undefined ? Number(p.agbd).toFixed(1) : 'n/d');
      var cl = p.classe !== undefined ? p.classe : 'n/d';
      var clNome = cl == 3 ? 'Floresta' : (cl == 4 ? 'Savana' : cl);
      var ua = p.UA || p.Subunidade ? ' [' + (p.UA || '') + (p.Subunidade ? ' s' + p.Subunidade : '') + ']' : '';
      rotulo.setValue(prefixo + ' (a ' + d + ' m): ' + yVal + ' Mg/ha | cl: ' + clNome + ua);
      rotulo.style().set('color', cor).set('fontWeight', 'bold');
    });
}

// série no ponto: uma imagem por ano com uma banda por coleção (composto) + carbono herbáceo em AGB equivalente
var ANOS_TODOS = []; for (var aa = V.ANO_INI; aa <= V.ANO_FIM; aa++) ANOS_TODOS.push(aa);
function serieNoPonto(pt) {
  var ims = ANOS_TODOS.map(function (a) {
    var n = contaClasses(a);
    // nomes de banda só com letras, números e _ (o GEE recusa parênteses, acentos e símbolos)
    var b = V.SERIES.map(function (s) { return integrada(a, s).rename('Integrada_' + s.id); });
    V.SERIES.forEach(function (s) { b.push(composto(s, a).rename('Composto_' + s.id)); });
    b.push(lenhosoPix(a, n).rename('Lenhoso_pixel_' + SC_INT().id), herbPix(a).rename('Herbaceo'));
    return ee.Image.cat(b).set('system:time_start', ee.Date.fromYMD(a, 7, 1).millis());
  });
  return ui.Chart.image.series({imageCollection: ee.ImageCollection.fromImages(ims), region: pt,
                                reducer: ee.Reducer.first(), scale: 30, xProperty: 'system:time_start'})
    .setOptions({title: 'AGB no ponto (Mg/ha) · expanda para baixar CSV', lineWidth: 2, pointSize: 3, interpolateNulls: false,
                 series: {}, vAxis: {title: 'Mg/ha', viewWindow: {min: 0}}, legend: {position: 'bottom'}, height: 240});
}
function entregaNoPonto(pt) {
  var ims = ANOS_TODOS.map(function (a) {
    return ee.Image.cat([entTot(a).rename('Total'), entFlo(a).rename('Florestal'), entHer(a).rename('Herbaceo')])
      .set('system:time_start', ee.Date.fromYMD(a, 7, 1).millis());
  });
  return ui.Chart.image.series({imageCollection: ee.ImageCollection.fromImages(ims), region: pt,
                                reducer: ee.Reducer.first(), scale: 30})
    .setOptions({title: '◆ Entrega no ponto (t C/ha) · expanda para CSV', lineWidth: 2, pointSize: 3,
                 colors: ['#08306b', '#1a9850', '#e0a030'], vAxis: {title: 't C/ha', viewWindow: {min: 0}},
                 legend: {position: 'bottom'}, height: 200});
}
function pesoNoPonto(pt) {
  var ims = ANOS_TODOS.map(function (a) {
    return pesoLenhoso(a).rename('peso_lenhoso').set('system:time_start', ee.Date.fromYMD(a, 7, 1).millis());
  });
  return ui.Chart.image.series({imageCollection: ee.ImageCollection.fromImages(ims), region: pt,
                                reducer: ee.Reducer.first(), scale: 30})
    .setOptions({title: 'Peso lenhoso no ponto (0 herbáceo · 1 lenhoso)', lineWidth: 2, pointSize: 3,
                 colors: ['#1a9850'], vAxis: {viewWindow: {min: 0, max: 1}}, legend: {position: 'none'}, height: 140});
}

// ---- comparar pontos: cada clique acumula um ponto (P1, P2, ...) num gráfico da integrada
var COMPARAR = false, PONTOS = [], lyrPontos = null, SERIE_COMP = 'ENTREGA';
var painelComp = ui.Panel({style: {position: 'bottom-left', width: '460px', maxHeight: '360px', shown: false}});
Map.add(painelComp);
function atualizaComparacao() {
  painelComp.clear();
  if (!PONTOS.length) { painelComp.add(ui.Label('Clique no mapa para adicionar pontos.', {fontSize: '11px'})); return; }
  var fc = ee.FeatureCollection(PONTOS);
  if (lyrPontos) Map.layers().remove(lyrPontos);
  lyrPontos = ui.Map.Layer(fc.style({color: 'ff00ff', pointSize: 6, width: 2}), {}, 'pontos comparados');
  Map.layers().add(lyrPontos);
  var ent = SERIE_COMP === 'ENTREGA' && (TIPO_FLO || TIPO_HER);
  var sc = SC[SERIE_COMP] || SC_INT();
  var itens = V.SERIES.map(function (s) { return s.id; }); if (TIPO_FLO || TIPO_HER) itens.unshift('ENTREGA');
  painelComp.add(ui.Select({items: itens, value: ent ? 'ENTREGA' : sc.id,
    onChange: function (v) { SERIE_COMP = v; atualizaComparacao(); }}));
  var ic = ee.ImageCollection.fromImages(ANOS_TODOS.map(function (a) {
    return (ent ? entTot(a).rename('agbd') : integrada(a, sc)).set('system:time_start', ee.Date.fromYMD(a, 7, 1).millis());
  }));
  painelComp.add(ui.Chart.image.seriesByRegion({imageCollection: ic, regions: fc, reducer: ee.Reducer.first(),
      band: 'agbd', scale: 30, xProperty: 'system:time_start', seriesProperty: 'rot'})
    .setOptions({title: (ent ? '◆ Entrega · carbono total, t C/ha' : '★ Integrada ' + sc.id + ' (' + V.INTEGRACAO + '), Mg/ha') + ' · por ponto · expanda para CSV', lineWidth: 2,
                 pointSize: 3, vAxis: {viewWindow: {min: 0}}, legend: {position: 'right'}, height: 300}));
  painelComp.add(ui.Button('limpar pontos', function () {
    PONTOS = []; if (lyrPontos) Map.layers().remove(lyrPontos); lyrPontos = null; atualizaComparacao();
  }));
}
function classesNoPonto(pt, rotulo, meu) {
  var bs = []; for (var a = V.ANO_INI; a <= V.ANO_FIM; a++) bs.push('classification_' + Math.min(a, 2025));
  c11All.select(bs).reduceRegion({reducer: ee.Reducer.first(), geometry: pt, scale: 30}).evaluate(function (r) {
    if (meu !== seq || !r) return;
    var txt = [];
    for (var a = V.ANO_INI; a <= V.ANO_FIM; a++) txt.push(String(a).slice(2) + ':' + r['classification_' + Math.min(a, 2025)]);
    rotulo.setValue('C11 por ano · ' + txt.join(' '));
  });
}

Map.onClick(function (c) {
  var meu = ++seq;
  var pt = ee.Geometry.Point([c.lon, c.lat]);
  if (COMPARAR) {
    PONTOS.push(ee.Feature(pt, {rot: 'P' + (PONTOS.length + 1) + ' (' + c.lon.toFixed(3) + ', ' + c.lat.toFixed(3) + ')'}));
    atualizaComparacao();
    return;
  }
  if (marcador) Map.layers().remove(marcador);
  marcador = ui.Map.Layer(pt, {color: 'ffff00'}, 'ponto inspecionado');
  Map.layers().add(marcador);
  insp.clear();
  insp.add(ui.Label('INSPECTOR · ' + ANO, {fontSize: '12px', fontWeight: 'bold', margin: '0 0 2px 0'}));
  insp.add(ui.Label('Coord: ' + c.lon.toFixed(4) + ', ' + c.lat.toFixed(4), {fontSize: '11px', color: '#555'}));

  if (TIPO_FLO || TIPO_HER) insp.add(entregaNoPonto(pt));
  insp.add(serieNoPonto(pt));
  insp.add(pesoNoPonto(pt));
  var rotCl = ui.Label('C11 por ano: …', {fontSize: '10px', color: '#444', margin: '0 0 4px 0'});
  insp.add(rotCl); classesNoPonto(pt, rotCl, meu);

  insp.add(ui.Label('Amostras de campo / treino', {fontSize: '11px', fontWeight: 'bold', margin: '4px 0 1px 0'}));
  var rotIFN = ui.Label('· IFN: …', {fontSize: '11px', margin: '1px 0'});
  var rotGEDI = ui.Label('· GEDI: …', {fontSize: '11px', margin: '1px 0'});
  insp.add(rotIFN); insp.add(rotGEDI);
  buscarPontoMaisProximo(ifn, pt, V.RAIO_BUSCA_IFN_M, rotIFN, '· IFN', '#08519c');
  buscarPontoMaisProximo(gedi, pt, V.RAIO_BUSCA_GEDI_M, rotGEDI, '· GEDI', '#b35806');

  var lc = available.filter(function (l) { return l.lulc; })[0];
  if (lc) { var rc = ui.Label('C11: …', {fontSize: '11px', margin: '3px 0 2px 0', fontWeight: 'bold'}); insp.add(rc); lerPixel(lc, pt, meu, rc); }

  GRUPOS.forEach(function (g) {
    var ls = available.filter(function (l) { return l.grupo === g[0]; });
    if (!ls.length) return;
    insp.add(ui.Label(g[1], {fontSize: '11px', fontWeight: 'bold', margin: '4px 0 1px 0'}));
    ls.forEach(function (l) {
      var rot = ui.Label('· ' + l.nome + ': …', {fontSize: '11px', margin: '1px 0 0 0'});
      insp.add(rot); lerPixel(l, pt, meu, rot);
    });
  });
});

// ===========================================================================
// PARTE 9 · DIAGNÓSTICO
// ===========================================================================
print('BAP · visualização v08 (produto de entrega + integrada) iniciada');
V.SERIES.forEach(function (s) {
  print(s.nome + ' · bandas da 1ª imagem:', ee.Image(ee.ImageCollection(s.col).first()).bandNames());
});
