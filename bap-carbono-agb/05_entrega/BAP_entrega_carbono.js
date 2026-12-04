// ════════════════════════════════════════════════════════════════════════
// BAP — ENTREGA: CARBONO ACIMA DO SOLO (t C/ha), 30 m, 2013–2025, DOIS ESTRATOS
//
//   ESTRATO FLORESTAL  →  <PASTA>/BAP_carbono_florestal_v1     bandas agb_carbon_2013 … agb_carbon_2025
//   ESTRATO HERBÁCEO   →  <PASTA>/BAP_carbono_herbaceo_v1      bandas agb_carbon_2013 … agb_carbon_2025
//   (com MODO_SAIDA 'anual': uma imagem por ano, …_<ano>, banda agb_carbon_<ano>)
//
// Carbono = biomassa seca acima do solo × 0,47.
//
// PARTIÇÃO DO PIXEL (os dois estratos SOMAM, sem contar duas vezes):
//   w = peso lenhoso do pixel no ano (prevalência no C11, janela ±JANELA anos):
//       anos em floresta/savana ÷ anos em floresta/savana/herbáceo/água
//   w = 1 também onde o lenhoso previsto é ALTO (≥ LIMIAR_LENHOSO_AGB), qualquer que seja a classe
//   florestal = w · C_lenhoso         (onde w > 0)
//   herbáceo  = (1 − w) · C_herbáceo  (na máscara herbácea, onde w < 1)
//   Pixel sempre floresta/savana: só florestal; sempre campo/pastagem/água sazonal: só herbáceo;
//   pixel que alterna: dividido entre os dois na proporção dos anos.
//
// MÁSCARA FLORESTAL (maior área possível): pixel que foi floresta (3) ou savana (4) em algum ano da
//   janela OU, em qualquer classe, lenhoso previsto ≥ LIMIAR_LENHOSO_AGB.
// MÁSCARA HERBÁCEA (contínua no período): pixel que foi 11, 12, 15 ou 33 em ALGUM ano de 2013–2025,
//   menos a água permanente (33 em todos os anos, ou o asset AGUA_PERMANENTE). A água sazonal fica
//   dentro, com o valor do regime de cheia do ano.
// ════════════════════════════════════════════════════════════════════════

var X = {
  ASSET_BAP: 'projects/ee-arcplan/assets/bap_pantanal_planalto',
  C11: 'projects/mapbiomas-public/assets/brazil/lulc/collection11/mapbiomas_brazil_collection11_coverage_v3',
  ANOS: [2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025],

  // ---- lenhoso (Mg/ha × 10; bandas agbd_floresta, agbd_savana)
  FLUXO_LENHOSO: 'C2',            // fluxo escolhido (30 m nativo); 'C4' = alternativa em 1 ha
  SERIES: {
    C4: 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/COLLECTION_00/PANTANAL_FOREST/BAP_AGBD_C4_V2',
    C2: 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/COLLECTION_00/PANTANAL_FOREST/BAP_AGBD_C2_V4'   // ← confira: coleção do C2 com a máscara corrigida
  },
  FATOR_LENHOSO: 10,
  MODELO_FORA: 'savana',          // modelo lenhoso onde o pixel nunca foi 3/4 na janela: 'savana' | 'floresta' | 'media'
  LIMIAR_LENHOSO_AGB: 30,         // Mg/ha de AGB: acima disto o pixel entra no florestal com w = 1 (≈ 14 t C/ha)

  // ---- herbáceo (Mg C/ha × 100; c_herb_final onde existe, c_herb_area no resto)
  COL_HERB: 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/COLLECTION_00/PANTANAL_GRASSLAND/BAP_AGB_HERB_V1',
  FATOR_HERB: 100,
  CLASSES_HERB: [11, 12, 15, 33],
  AGUA_PERMANENTE: '',            // asset de água permanente (1 = água); '' = 33 em todos os anos do C11
  AGUA_PERM_MIN_FRAC: 1.0,        // sem asset: fração dos anos como 33 para ser permanente
  // Preenchimento do herbáceo onde o ano não tem valor (o GPP vem vazio sobre água: em anos de cheia,
  // como 2018, a planície alagada fica sem dado). Ordem: mediana do próprio pixel nos outros anos com o
  // MESMO regime de cheia → mediana do pixel em todos os outros anos → alvo de campo do regime do ano.
  // Só a água permanente fica de fora.
  PREENCHER_HERB: true,
  ALVO_REGIME_MS: [3.4, 3.4, 1.1], // Mg/ha, [nunca, sazonal, longa] (mesmos alvos da calibração)

  FRACAO_C: 0.47,
  JANELA: 2,

  // ---- saída
  MODO_SAIDA: 'multibanda',       // 'multibanda' (1 imagem por estrato) | 'anual' (1 imagem por ano e estrato)
  PASTA: 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/COLLECTION_00/BAP_ENTREGA',
  VERSAO: 'v1',
  EXPORTAR: false,
  ANO_PREVIA: 2018
};

var bap = ee.FeatureCollection(X.ASSET_BAP);
var regiao = bap.union(1).geometry();
var DENTRO = ee.Image(0).paint(bap, 1).eq(1);
var c11 = ee.Image(X.C11);
var PROJ = c11.projection();                       // grade 30 m do MapBiomas (EPSG:4326)
function cls(a) { return c11.select('classification_' + Math.min(Math.max(a, 1985), 2025)); }
function em(c, lista) { var m = ee.Image(0); lista.forEach(function (k) { m = m.or(c.eq(k)); }); return m; }

// ---- água permanente e máscara herbácea fixa
var n33 = ee.Image(0), nHerbAlgum = ee.Image(0);
X.ANOS.forEach(function (a) { n33 = n33.add(cls(a).eq(33)); nHerbAlgum = nHerbAlgum.or(em(cls(a), X.CLASSES_HERB)); });
var AGUA_PERM = X.AGUA_PERMANENTE ? ee.Image(X.AGUA_PERMANENTE).select(0).unmask(0).gt(0)
                                  : n33.gte(Math.ceil(X.AGUA_PERM_MIN_FRAC * X.ANOS.length));
var MASC_HERB = nHerbAlgum.and(AGUA_PERM.not()).and(DENTRO);

// ---- entradas por ano
var colLen = ee.ImageCollection(X.SERIES[X.FLUXO_LENHOSO]);
var anosLen = colLen.aggregate_array('ano').getInfo();
var faltam = X.ANOS.filter(function (a) { return anosLen.indexOf(a) < 0; });
if (faltam.length) throw new Error('Coleção ' + X.FLUXO_LENHOSO + ' sem os anos ' + faltam.join(', ') + ': confira X.SERIES');
print('Lenhoso: fluxo ' + X.FLUXO_LENHOSO + ' · ' + X.SERIES[X.FLUXO_LENHOSO]);
var colHerb = ee.ImageCollection(X.COL_HERB);
var bandasHerb = ee.Image(colHerb.first()).bandNames().getInfo();
function lenhosoAGB(ano, nF, nS) {             // Mg/ha
  var im = ee.Image(colLen.filter(ee.Filter.eq('ano', ano)).first());
  var F = im.select('agbd_floresta').divide(X.FATOR_LENHOSO), S = im.select('agbd_savana').divide(X.FATOR_LENHOSO);
  var nL = nF.add(nS), w3 = nF.divide(nL.max(1));
  var fora = X.MODELO_FORA === 'floresta' ? F : (X.MODELO_FORA === 'media' ? F.add(S).divide(2) : S);
  return F.multiply(w3).add(S.multiply(ee.Image(1).subtract(w3))).where(nL.eq(0), fora).toFloat();
}
var TEM_REGIME = bandasHerb.indexOf('regime') >= 0;
function herbBruto(ano) {                      // Mg C/ha do ano, vazio onde não há valor
  var im = ee.Image(colHerb.filter(ee.Filter.eq('ano', ano)).first());
  var bs = ['c_herb_area', 'c_herb_final'].filter(function (b) { return bandasHerb.indexOf(b) >= 0; });
  if (!bs.length) bs = ['c_herb'];
  var c = ee.ImageCollection(bs.map(function (b) { return im.select(b).divide(X.FATOR_HERB).rename('c').toFloat(); }))
    .mosaic().rename('c');
  return {c: c, reg: TEM_REGIME ? im.select('regime').unmask(0) : null};
}
function herbC(ano) {                          // Mg C/ha, preenchido (ver PREENCHER_HERB)
  var b = herbBruto(ano);
  if (!X.PREENCHER_HERB) return b.c;
  var outros = X.ANOS.filter(function (a) { return a !== ano; }).map(herbBruto);
  var todos = ee.ImageCollection(outros.map(function (o) { return o.c; })).median();
  var c = b.c;
  if (TEM_REGIME) {
    var mesmo = ee.ImageCollection(outros.map(function (o) { return o.c.updateMask(o.reg.eq(b.reg)); })).median();
    var alvo = b.reg.remap([0, 1, 2], X.ALVO_REGIME_MS.map(function (v) { return v * X.FRACAO_C; })).toFloat();
    c = c.unmask(mesmo).unmask(todos).unmask(alvo);
  } else {
    c = c.unmask(todos).unmask(X.ALVO_REGIME_MS[0] * X.FRACAO_C);
  }
  return c.rename('c').toFloat();
}

// ---- partição de um ano
function estratos(ano) {
  var a0 = Math.max(X.ANOS[0], ano - X.JANELA), a1 = Math.min(X.ANOS[X.ANOS.length - 1], ano + X.JANELA);
  var nF = ee.Image(0), nS = ee.Image(0), nH = ee.Image(0);
  for (var a = a0; a <= a1; a++) {
    var c = cls(a); nF = nF.add(c.eq(3)); nS = nS.add(c.eq(4)); nH = nH.add(em(c, X.CLASSES_HERB));
  }
  var nL = nF.add(nS), tot = nL.add(nH);
  var W = lenhosoAGB(ano, nF, nS);
  var alto = W.gte(X.LIMIAR_LENHOSO_AGB);
  var w = nL.divide(tot.max(1)).where(tot.eq(0), 0).where(alto, 1);
  var mascFlo = nL.gt(0).or(alto).and(w.gt(0)).and(DENTRO);
  var flo = W.multiply(w).multiply(X.FRACAO_C).updateMask(mascFlo);
  var her = herbC(ano).unmask(0).multiply(ee.Image(1).subtract(w)).updateMask(MASC_HERB.and(w.lt(1)));
  var nome = 'agb_carbon_' + ano;
  return {florestal: flo.rename(nome).toFloat(), herbaceo: her.rename(nome).toFloat(), w: w};
}

// ---- prévia
var VIS = {min: 0, max: 50, palette: ['#ffffe5', '#d9f0a3', '#78c679', '#238443', '#004529']};
var VISH = {min: 0, max: 3, palette: ['#fff7bc', '#fec44f', '#addd8e', '#31a354']};
var p = estratos(X.ANO_PREVIA);
Map.setOptions('SATELLITE');
Map.centerObject(bap, 7);
Map.addLayer(p.florestal, VIS, 'Florestal ' + X.ANO_PREVIA + ' (t C/ha)');
Map.addLayer(p.herbaceo, VISH, 'Herbáceo ' + X.ANO_PREVIA + ' (t C/ha)');
Map.addLayer(p.florestal.unmask(0).add(p.herbaceo.unmask(0)).updateMask(p.florestal.mask().or(p.herbaceo.mask())),
  VIS, 'Soma florestal + herbáceo ' + X.ANO_PREVIA + ' (t C/ha)', false);
Map.addLayer(AGUA_PERM.selfMask().updateMask(DENTRO), {palette: ['#08306b']}, 'Água permanente (fora do herbáceo)', false);
Map.addLayer(p.w.updateMask(DENTRO), {min: 0, max: 1, palette: ['#e0a030', '#f7f7f7', '#1a9850']}, 'Peso lenhoso w', false);
Map.addLayer(bap.style({color: 'ffffff', fillColor: '00000000', width: 1.5}), {}, 'BAP');

// ---- quanto do herbáceo do ano de prévia veio do preenchimento (dentro da máscara herbácea)
var km2 = ee.Image.pixelArea().divide(1e6);
print('Herbáceo ' + X.ANO_PREVIA + ' · km² na máscara / km² sem valor original (preenchidos):',
  ee.Image.cat([km2.updateMask(MASC_HERB).rename('mascara'),
                km2.updateMask(MASC_HERB.and(herbBruto(X.ANO_PREVIA).c.mask().not())).rename('preenchidos')])
    .reduceRegion({reducer: ee.Reducer.sum(), geometry: regiao, scale: 500, maxPixels: 1e13, tileScale: 4}));
Map.addLayer(MASC_HERB.and(herbBruto(X.ANO_PREVIA).c.mask().not()).selfMask(), {palette: ['#d7301f']},
  'Herbáceo preenchido em ' + X.ANO_PREVIA + ' (sem valor original)', false);

// ---- conferência rápida (5 km): totais do ano de prévia
var ha = ee.Image.pixelArea().divide(1e4);
print('Totais ' + X.ANO_PREVIA + ' (Mt C, conferência a 1 km):', ee.Image.cat([
    p.florestal.unmask(0).multiply(ha).rename('florestal_MtC'), p.herbaceo.unmask(0).multiply(ha).rename('herbaceo_MtC')])
  .updateMask(DENTRO).reduceRegion({reducer: ee.Reducer.sum(), geometry: regiao, scale: 1000, maxPixels: 1e13, tileScale: 4})
  .map(function (k, v) { return ee.Number(v).divide(1e6); }));

// ---- export
var META = {versao: X.VERSAO, unidade: 't C/ha', fracao_carbono: X.FRACAO_C, periodo: '2013-2025', resolucao_m: 30,
            fluxo_lenhoso: X.FLUXO_LENHOSO, janela_prevalencia: X.JANELA, limiar_lenhoso_agb_mg_ha: X.LIMIAR_LENHOSO_AGB,
            fonte_herbaceo: X.COL_HERB, regiao: 'Bacia do Alto Paraguai (BAP)'};
function exporta(img, nome, estrato) {
  Export.image.toAsset({image: img.set(META).set('estrato', estrato), description: nome, assetId: X.PASTA + '/' + nome,
    region: regiao.bounds(1), crs: PROJ.crs().getInfo(), crsTransform: PROJ.getInfo().transform,
    maxPixels: 1e13, pyramidingPolicy: {'.default': 'mean'}});
}
if (X.EXPORTAR) {
  var porAno = X.ANOS.map(estratos);
  if (X.MODO_SAIDA === 'multibanda') {
    exporta(ee.Image.cat(porAno.map(function (e) { return e.florestal; })), 'BAP_carbono_florestal_' + X.VERSAO, 'florestal');
    exporta(ee.Image.cat(porAno.map(function (e) { return e.herbaceo; })), 'BAP_carbono_herbaceo_' + X.VERSAO, 'herbaceo');
  } else {
    X.ANOS.forEach(function (ano, i) {
      exporta(porAno[i].florestal.set('ano', ano), 'BAP_carbono_florestal_' + X.VERSAO + '_' + ano, 'florestal');
      exporta(porAno[i].herbaceo.set('ano', ano), 'BAP_carbono_herbaceo_' + X.VERSAO + '_' + ano, 'herbaceo');
    });
  }
  print('Exports agendados (' + X.MODO_SAIDA + '). Crie antes a pasta ' + X.PASTA);
}
