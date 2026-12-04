// ════════════════════════════════════════════════════════════════════════
// BAP — COMPARAÇÃO DE ABORDAGENS PARA A BIOMASSA HERBÁCEA (Mg/ha), 2013–2025
//
// Abordagens (todas em Mg/ha de matéria seca; carbono = × FRACAO_C):
//   gpp_orig   GPP × fator × 30/365 (regra MapBiomas Pastagem/LAPIG; o produto é carbono, ÷ FRACAO_C)
//   gpp_cal    o mesmo GPP com τ calibrado na BAP por classe × regime de cheia (BAP_herbaceo_anual.js)
//   fon_anual  modelo espectral de Fonseca (UFRGS, campo nativo do Pampa), média de jan–dez do ano
//   fon_umida  Fonseca, média da estação úmida do Pantanal (dez do ano anterior – abr)
//   fon_seca   Fonseca, média da seca do Pantanal (mai – nov)
//   fon_max    Fonseca, máximo da estação úmida, como no script original (pico da estação)
//   Fonseca: biomassa (kg MS/ha) = exp(5,8195 + 26,1616·red + 21,6240·swir1 − 48,9521·swir2),
//   reflectância de superfície ETM+ (OLI convertido por Roy et al. 2016), com teto CLAMP_KG.
//
// O que o script mostra:
//   1. mapas do ANO_PREVIA lado a lado (mesma rampa);
//   2. tabela no console: mediana de cada abordagem por estrato (classe × regime de cheia) contra
//      a biomassa de campo da literatura (alvos);
//   3. fração de observações no teto do Fonseca (se for alta, o teto corta o campo);
//   4. correlação de Spearman entre as abordagens nos pixels herbáceos (concordam no padrão?);
//   5. série 2013–2025 da mediana por classe para cada abordagem;
//   6. clique no mapa: série de todas as abordagens no ponto.
// Export opcional: ImageCollection com uma banda por abordagem (Mg/ha × 100).
// ════════════════════════════════════════════════════════════════════════

var P = {
  ASSET_BAP: 'projects/ee-arcplan/assets/bap_pantanal_planalto',
  C11: 'projects/mapbiomas-public/assets/brazil/lulc/collection11/mapbiomas_brazil_collection11_coverage_v3',
  CLASSES: [11, 12, 15],           // campo alagado, campestre, pastagem (Fonseca usa 7, 11, 12, 50)
  ANOS: [2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025],
  ANO_PREVIA: 2018,
  FRACAO_C: 0.47,

  // ---- Fonseca
  USAR_L7: true,                   // o método original usa L5/L7/L8/L9; sem L7, a estação úmida de 2013 (dez/2012–abr/2013) fica vazia
  CLAMP_KG: 3000,                  // teto do script (kg MS/ha); 3 Mg/ha fica abaixo das médias de campo do Pantanal
  NUVEM_MAX: 80,
  UMIDA_MESES: [12, 4],            // dez (ano anterior) a abr
  SECA_MESES: [5, 11],             // mai a nov

  // ---- GPP (iguais a BAP_herbaceo_anual.js)
  GPP: 'projects/global-pasture-watch/assets/ggpp-30m/v1-1/ugpp_m',
  FATOR_CLASSE: {11: 0.91, 15: 0.50, 12: 0.86},
  ALVO_MS: {11: [3.4, 3.4, 1.1], 12: [3.5, 3.5, 3.5], 15: [2.9, 2.9, 2.9]},   // Mg/ha, [nunca, sazonal, longa]
  INUND_FREQ: 'projects/mapbiomas-brazil/assets/LAND-COVER/COLLECTION-11/GENERAL/SAMPLES/PANTANAL/mensal/Pant_freq_acumulada_1985_2025',
  FREQ_LIMIAR: null,
  CAL_ANOS: [2013, 2016],
  CAL_CLASSE_ANO: 2015,

  ESCALA_DIAG: 250,                // escala das estatísticas (m)
  ESCALA_SERIE: 500,
  N_AMOSTRA: 4000,                 // pixels para a correlação
  FAZER_SERIE: true,               // série 2013–2025 por classe (a parte mais lenta)
  EXPORTAR_ESTAT: true,            // estatísticas como tarefas (CSV no Drive) em vez de print (evita timeout)
  PASTA_DRIVE: 'BAP_herbaceo',

  EXPORTAR: false,
  COLECAO_SAIDA: 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/COLLECTION_00/PANTANAL_GRASSLAND/BAP_HERB_COMPARA_V1',
  FATOR_SAIDA: 100
};

var ABORD = ['gpp_orig', 'gpp_cal', 'fon_anual', 'fon_umida', 'fon_seca', 'fon_max'];
var NOMES = {gpp_orig: 'GPP original (30 d)', gpp_cal: 'GPP calibrado BAP', fon_anual: 'Fonseca média anual',
             fon_umida: 'Fonseca média úmida (dez–abr)', fon_seca: 'Fonseca média seca (mai–nov)', fon_max: 'Fonseca máximo úmida'};

var bap = ee.FeatureCollection(P.ASSET_BAP);
var regiao = bap.union(1).geometry();
var DENTRO = ee.Image(0).paint(bap, 1).eq(1).selfMask();
var c11All = ee.Image(P.C11);
function classe(ano) { return c11All.select('classification_' + Math.min(ano, 2025)); }
function mascHerb(ano) {
  var c = classe(ano), m = ee.Image(0);
  P.CLASSES.forEach(function (k) { m = m.or(c.eq(k)); });
  return m.selfMask().updateMask(DENTRO);
}

// ════════════════════════════════════════════════════════════════════════
// FONSECA
// ════════════════════════════════════════════════════════════════════════
var BANDAS = ['blue', 'green', 'red', 'nir', 'swir1', 'swir2'];
var SLOPES = ee.Image.constant([0.8474, 0.8483, 0.9047, 0.8462, 0.8937, 0.9071]).rename(BANDAS);
var ITCPS = ee.Image.constant([0.0003, 0.0088, 0.0061, 0.0412, 0.0254, 0.0172]).rename(BANDAS);
function nuvem(im) {
  var qa = im.select('QA_PIXEL');
  return im.updateMask(qa.bitwiseAnd(1 << 1).eq(0).and(qa.bitwiseAnd(1 << 2).eq(0))
    .and(qa.bitwiseAnd(1 << 3).eq(0)).and(qa.bitwiseAnd(1 << 4).eq(0)));
}
function prepEtm(im) {
  return nuvem(im).select(['SR_B1', 'SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B7'], BANDAS)
    .multiply(0.0000275).add(-0.2).copyProperties(im, ['system:time_start']);
}
function prepOli(im) {
  return nuvem(im).select(['SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B6', 'SR_B7'], BANDAS)
    .multiply(0.0000275).add(-0.2).subtract(ITCPS).divide(SLOPES).copyProperties(im, ['system:time_start']);
}
function landsat(ini, fim) {
  function f(id) {
    return ee.ImageCollection(id).filterBounds(regiao).filterDate(ini, fim).filter(ee.Filter.lt('CLOUD_COVER', P.NUVEM_MAX));
  }
  var col = f('LANDSAT/LC08/C02/T1_L2').map(prepOli).merge(f('LANDSAT/LC09/C02/T1_L2').map(prepOli));
  if (P.USAR_L7) col = col.merge(f('LANDSAT/LE07/C02/T1_L2').map(prepEtm));
  return col;
}
function bioFonseca(im) {
  var bruto = im.expression('exp(5.8195 + 26.1616 * red + 21.6240 * swir1 - 48.9521 * swir2)',
    {red: im.select('red'), swir1: im.select('swir1'), swir2: im.select('swir2')});
  return ee.Image.cat([bruto.clamp(0, P.CLAMP_KG).rename('bio'), bruto.gte(P.CLAMP_KG).rename('teto')]);
}
function fonseca(ano) {
  var anual = landsat(ano + '-01-01', (ano + 1) + '-01-01').map(bioFonseca);
  function d(a, m) { return a + '-' + (m < 10 ? '0' + m : m) + '-01'; }
  var u = P.UMIDA_MESES, sc = P.SECA_MESES;
  var umida = landsat(u[0] > u[1] ? d(ano - 1, u[0]) : d(ano, u[0]),
                      u[1] === 12 ? d(ano + 1, 1) : d(ano, u[1] + 1)).map(bioFonseca);
  var seca = landsat(d(ano, sc[0]), sc[1] === 12 ? d(ano + 1, 1) : d(ano, sc[1] + 1)).map(bioFonseca);
  return ee.Image.cat([
    anual.select('bio').mean().divide(1000).rename('fon_anual'),
    umida.select('bio').mean().divide(1000).rename('fon_umida'),
    seca.select('bio').mean().divide(1000).rename('fon_seca'),
    umida.select('bio').max().divide(1000).rename('fon_max'),
    anual.select('teto').mean().rename('frac_teto')
  ]);
}

// ════════════════════════════════════════════════════════════════════════
// GPP (original e calibrado)
// ════════════════════════════════════════════════════════════════════════
var gppCol = ee.ImageCollection(P.GPP);
var anosGpp = gppCol.aggregate_array('system:index').map(function (s) { return ee.Number.parse(s); }).sort().getInfo();
function anoGpp(ano) { return anosGpp.reduce(function (m, a) { return Math.abs(a - ano) < Math.abs(m - ano) ? a : m; }, anosGpp[0]); }
function gppAno(ano) {
  var g = ee.Image(gppCol.filter(ee.Filter.eq('system:index', String(anoGpp(ano)))).first()).select(0);
  return g.updateMask(g.gte(0)).multiply(0.01);   // valores negativos (−65535 = sem dado) fora
}
function fatorClasse(c) {
  var f = ee.Image(0);
  Object.keys(P.FATOR_CLASSE).forEach(function (k) { f = f.where(c.eq(parseInt(k, 10)), P.FATOR_CLASSE[k]); });
  return f.updateMask(f.gt(0));
}
var freq = ee.Image(P.INUND_FREQ).select(0).toFloat().unmask(0).rename('freq');
var limiar = P.FREQ_LIMIAR !== null ? ee.Number(P.FREQ_LIMIAR) :
  ee.Number(freq.updateMask(freq.gt(0).and(classe(P.CAL_CLASSE_ANO).eq(11))).updateMask(DENTRO)
    .reduceRegion({reducer: ee.Reducer.median(), geometry: regiao, scale: P.ESCALA_DIAG, maxPixels: 1e13, tileScale: 4}).get('freq'));
var regime = ee.Image(0).where(freq.gt(0), 1).where(freq.gt(limiar), 2).rename('regime');
function estrato(ano) { return classe(ano).multiply(10).add(regime).updateMask(mascHerb(ano)).rename('estrato'); }

var ALVO_C = {};
Object.keys(P.ALVO_MS).forEach(function (k) {
  P.ALVO_MS[k].forEach(function (v, r) { ALVO_C[String(parseInt(k, 10) * 10 + r)] = v * P.FRACAO_C; });
});
var anosCal = []; for (var a0 = P.CAL_ANOS[0]; a0 <= P.CAL_ANOS[1]; a0++) anosCal.push(a0);
var gppfCal = ee.ImageCollection(anosCal.map(gppAno)).mean().multiply(fatorClasse(classe(P.CAL_CLASSE_ANO))).rename('gppf');
var grCal = ee.List(gppfCal.addBands(estrato(P.CAL_CLASSE_ANO)).reduceRegion({
  reducer: ee.Reducer.median().group({groupField: 1, groupName: 'estrato'}),
  geometry: regiao, scale: P.ESCALA_DIAG, maxPixels: 1e13, tileScale: 4}).get('groups'));
var alvoDict = ee.Dictionary(ALVO_C);
var calFc = ee.FeatureCollection(grCal.map(function (g) {
  g = ee.Dictionary(g);
  var e = ee.Number(g.get('estrato')).int(), med = ee.Number(g.get('median'));
  var alvo = ee.Number(alvoDict.get(e.format('%d'), -1));
  return ee.Feature(null, {estrato: e, k: ee.Number(ee.Algorithms.If(alvo.gt(0).and(med.gt(0)), alvo.divide(med), 0))});
})).filter(ee.Filter.gt('k', 0));
var KEYS = calFc.aggregate_array('estrato'), KS = calFc.aggregate_array('k');
function kImg(est) {
  var k = est.remap(KEYS, KS, -1), k1 = est.divide(10).floor().multiply(10).add(1).remap(KEYS, KS, -1);
  return k.where(k.lt(0), k1).where(k.lt(0).and(k1.lt(0)), 30 / 365);
}

// ════════════════════════════════════════════════════════════════════════
// TODAS AS ABORDAGENS DE UM ANO
// ════════════════════════════════════════════════════════════════════════
function abordagens(ano) {
  var c = classe(ano), est = estrato(ano), gf = gppAno(ano).multiply(fatorClasse(c));
  var orig = gf.multiply(30 / 365).divide(P.FRACAO_C).rename('gpp_orig');
  var cal = gf.multiply(kImg(est)).divide(P.FRACAO_C).rename('gpp_cal');
  return ee.Image.cat([orig, cal, fonseca(ano)]).updateMask(mascHerb(ano))
    .addBands(est.toFloat()).addBands(c.rename('classe_c11').toFloat())
    .set({ano: ano, gpp_ano: anoGpp(ano), 'system:time_start': ee.Date.fromYMD(ano, 7, 1).millis()});
}

// ════════════════════════════════════════════════════════════════════════
// 1. MAPAS DO ANO DE PRÉVIA
// ════════════════════════════════════════════════════════════════════════
var VIS = {min: 0, max: 6, palette: ['#f7fcb9', '#addd8e', '#41ab5d', '#006837', '#00341c']};
Map.setOptions('SATELLITE');
Map.centerObject(bap, 7);
var prev = abordagens(P.ANO_PREVIA);
ABORD.forEach(function (b, i) {
  Map.addLayer(prev.select(b), VIS, NOMES[b] + ' ' + P.ANO_PREVIA + ' (Mg/ha)', i === 1, 0.9);
});
Map.addLayer(prev.select('frac_teto'), {min: 0, max: 0.5, palette: ['#ffffff', '#fdae61', '#d7191c']},
  'Fonseca: fração das observações no teto (' + P.CLAMP_KG + ' kg)', false);
Map.addLayer(prev.select('gpp_cal').subtract(prev.select('fon_anual')),
  {min: -3, max: 3, palette: ['#b2182b', '#f7f7f7', '#2166ac']}, 'GPP calibrado − Fonseca anual (Mg/ha)', false);
Map.addLayer(bap.style({color: 'ffffff', fillColor: '00000000', width: 1.5}), {}, 'BAP');

// ════════════════════════════════════════════════════════════════════════
// 2–4. DIAGNÓSTICOS NO ANO DE PRÉVIA
// ════════════════════════════════════════════════════════════════════════
var BAND_DIAG = ABORD.concat(['frac_teto']);
var grupos = ee.List(prev.select(BAND_DIAG).addBands(prev.select('estrato')).reduceRegion({
  reducer: ee.Reducer.median().repeat(BAND_DIAG.length).group({groupField: BAND_DIAG.length, groupName: 'estrato'}),
  geometry: regiao, scale: P.ESCALA_DIAG, maxPixels: 1e13, tileScale: 8}).get('groups'));
var tabela = ee.FeatureCollection(grupos.map(function (g) {
  g = ee.Dictionary(g);
  var e = ee.Number(g.get('estrato')).int();
  var med = ee.List(g.get('median'));
  var props = {estrato: e, classe: e.divide(10).floor(), regime: e.mod(10),
               alvo_campo: ee.Number(alvoDict.get(e.format('%d'), -1)).divide(P.FRACAO_C)};
  BAND_DIAG.forEach(function (b, i) { props[b] = med.get(i); });
  return ee.Feature(null, props);
})).sort('estrato');
print('Mediana por estrato em ' + P.ANO_PREVIA + ' (Mg/ha; regime 0 nunca, 1 sazonal, 2 longa; alvo = campo, literatura):', tabela);
print(ui.Chart.feature.byFeature(tabela.map(function (f) { return f.set('rot', ee.Number(f.get('estrato')).format('%d')); }),
  'rot', ['alvo_campo'].concat(ABORD)).setChartType('ColumnChart')
  .setOptions({title: 'Mediana por estrato (' + P.ANO_PREVIA + ') × biomassa de campo', vAxis: {title: 'Mg/ha', viewWindow: {min: 0}},
               hAxis: {title: 'estrato (classe×10 + regime)'}, legend: {position: 'bottom'}}));

var amostra = prev.select(ABORD).addBands(prev.select('classe_c11')).sample({region: regiao, scale: 30,
  numPixels: P.N_AMOSTRA * 5, seed: 2021, geometries: false, tileScale: 8}).limit(P.N_AMOSTRA);
var pares = [['gpp_cal', 'fon_anual'], ['gpp_cal', 'fon_umida'], ['gpp_cal', 'fon_seca'], ['gpp_cal', 'fon_max'], ['fon_umida', 'fon_seca'], ['fon_anual', 'fon_max'], ['gpp_orig', 'gpp_cal']];
var grupoCorr = [['todas', amostra]].concat(P.CLASSES.map(function (k) {
  return [String(k), amostra.filter(ee.Filter.eq('classe_c11', k))];
}));
var corr = ee.FeatureCollection(grupoCorr.map(function (gc) {
  return ee.FeatureCollection(pares.map(function (p) {
    var r = gc[1].reduceColumns(ee.Reducer.spearmansCorrelation(), p);
    return ee.Feature(null, {classe: gc[0], par: p[0] + ' x ' + p[1], spearman: r.get('correlation'), n: gc[1].size()});
  }));
})).flatten();
function saida(fc, nome, titulo) {
  if (P.EXPORTAR_ESTAT) {
    Export.table.toDrive({collection: fc, description: nome, folder: P.PASTA_DRIVE, fileNamePrefix: nome, fileFormat: 'CSV'});
    print(titulo + ' → tarefa ' + nome + ' (aba Tasks; CSV na pasta ' + P.PASTA_DRIVE + ' do Drive)');
  } else {
    print(titulo, fc);
  }
}
saida(tabela, 'herb_estratos_' + P.ANO_PREVIA, 'Mediana por estrato');
saida(corr, 'herb_spearman_' + P.ANO_PREVIA, 'Spearman entre abordagens (geral e por classe)');

// ════════════════════════════════════════════════════════════════════════
// 5. SÉRIE 2013–2025 DA MEDIANA POR CLASSE
// ════════════════════════════════════════════════════════════════════════
if (P.FAZER_SERIE) {
  var serie = ee.FeatureCollection(P.ANOS.map(function (ano) {
    var im = abordagens(ano);
    var g = ee.List(im.select(ABORD).addBands(im.select('classe_c11')).reduceRegion({
      reducer: ee.Reducer.median().repeat(ABORD.length).group({groupField: ABORD.length, groupName: 'classe'}),
      geometry: regiao, scale: P.ESCALA_SERIE, maxPixels: 1e13, tileScale: 8}).get('groups'));
    return ee.FeatureCollection(g.map(function (d) {
      d = ee.Dictionary(d);
      var med = ee.List(d.get('median')), props = {ano: ano, classe: ee.Number(d.get('classe')).int()};
      ABORD.forEach(function (b, i) { props[b] = med.get(i); });
      return ee.Feature(null, props);
    }));
  })).flatten();
  if (P.EXPORTAR_ESTAT) {
    saida(serie.sort('ano'), 'herb_serie_classes', 'Série 2013–2025 por classe');
  } else {
    P.CLASSES.forEach(function (k) {
      print(ui.Chart.feature.byFeature(serie.filter(ee.Filter.eq('classe', k)).sort('ano'), 'ano', ABORD)
        .setOptions({title: 'Classe ' + k + ' · mediana na BAP por ano (Mg/ha)', lineWidth: 2, pointSize: 3,
                     vAxis: {title: 'Mg/ha', viewWindow: {min: 0}}, hAxis: {format: '####'}, legend: {position: 'bottom'}}));
    });
  }
}

// ════════════════════════════════════════════════════════════════════════
// 6. CLIQUE: SÉRIE NO PONTO
// ════════════════════════════════════════════════════════════════════════
var painel = ui.Panel({style: {position: 'top-right', width: '380px', maxHeight: '480px'}});
painel.add(ui.Label('Clique num campo/pastagem para a série das abordagens', {fontSize: '12px', fontWeight: 'bold'}));
Map.add(painel);
Map.style().set('cursor', 'crosshair');
Map.onClick(function (c) {
  var pt = ee.Geometry.Point([c.lon, c.lat]);
  painel.clear();
  painel.add(ui.Label('Ponto ' + c.lon.toFixed(4) + ', ' + c.lat.toFixed(4), {fontSize: '11px'}));
  var ic = ee.ImageCollection.fromImages(P.ANOS.map(function (a) { return abordagens(a).select(ABORD); }));
  painel.add(ui.Chart.image.series({imageCollection: ic, region: pt, reducer: ee.Reducer.first(), scale: 30})
    .setOptions({title: 'Biomassa herbácea (Mg/ha)', lineWidth: 2, pointSize: 3, vAxis: {viewWindow: {min: 0}},
                 legend: {position: 'bottom'}, height: 260}));
});

// ════════════════════════════════════════════════════════════════════════
// EXPORT
// ════════════════════════════════════════════════════════════════════════
if (P.EXPORTAR) {
  P.ANOS.forEach(function (ano) {
    var im = abordagens(ano);
    var img = im.select(ABORD).multiply(P.FATOR_SAIDA).round().toUint16()
      .addBands(im.select('frac_teto').multiply(100).round().toUint8())
      .addBands(im.select(['estrato', 'classe_c11']).toUint16())
      .set({ano: ano, gpp_ano: anoGpp(ano), unidade: 'Mg/ha x ' + P.FATOR_SAIDA + ' (frac_teto em %)',
            'system:time_start': ee.Date.fromYMD(ano, 1, 1).millis()});
    var nome = 'BAP_HERB_COMPARA_v1_' + ano;
    Export.image.toAsset({image: img, description: nome, assetId: P.COLECAO_SAIDA + '/' + nome,
      region: regiao.bounds(1), scale: 30, crs: 'EPSG:4326', maxPixels: 1e13,
      pyramidingPolicy: {'.default': 'mean', estrato: 'mode', classe_c11: 'mode'}});
  });
  print('Exports agendados:', P.ANOS.length);
}
