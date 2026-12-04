// ════════════════════════════════════════════════════════════════════════
// BAP — UNIDADE DE INUNDAÇÃO SAZONAL: as classes 33, 11, 12 e 7 se alternam com a cheia?
//
// Ideia: no Pantanal, o mesmo pixel pode ser água (33) num ano, campo alagado (11) noutro,
// campestre (12) ou classe 7 num ano seco. Se essa troca acompanha a frequência de inundação,
// essas áreas deveriam ser uma unidade só para o herbáceo, com o valor ditado pela cheia do ano
// e não pela classe do mapa.
//
// O script testa isso e propõe a unidade:
//   1. por pixel, em ANOS: quantos anos em cada classe do conjunto, quantos anos no conjunto,
//      quantas trocas entre classes do conjunto de um ano para o outro;
//   2. faixas de frequência de inundação (nunca alagou + quintis da frequência > 0);
//   3. tabelas (CSV no Drive):
//      unid_faixas     por faixa de frequência: área sempre no conjunto, área que troca de classe
//                      dentro do conjunto, área por classe dominante, trocas médias;
//      unid_transicoes transições ano a ano entre 7, 11, 12, 33 e "outra", por faixa de frequência;
//      unid_anual      por ano, área de cada classe dentro da unidade e área alagada no ano
//                      (distância horizontal ≤ DIST_INUNDADO_M): a classe acompanha a cheia?
//   4. imagem da unidade (asset opcional): 0 fora, 1 sempre no conjunto e estável,
//      2 sempre no conjunto e alterna (unidade dinâmica), 3 entra e sai do conjunto.
// ════════════════════════════════════════════════════════════════════════

var U = {
  ASSET_BAP: 'projects/ee-arcplan/assets/bap_pantanal_planalto',
  C11: 'projects/mapbiomas-public/assets/brazil/lulc/collection11/mapbiomas_brazil_collection11_coverage_v3',
  CONJUNTO: [33, 11, 12, 7],
  ANOS: [2013, 2025],            // período para contar classes e trocas (pode usar 1985–2025)
  MIN_FRAC_CONJUNTO: 0.8,        // fração dos anos no conjunto para o pixel ser "do conjunto"
  INUND_FREQ: 'projects/mapbiomas-brazil/assets/LAND-COVER/COLLECTION-11/GENERAL/SAMPLES/PANTANAL/mensal/Pant_freq_acumulada_1985_2025',
  INUND_DIST: 'projects/mapbiomas-brazil/assets/LAND-COVER/COLLECTION-11/GENERAL/SAMPLES/PANTANAL/mensal/Pant_dist_horizontal_inundado_1985_2025',
  DIST_PADRAO: 'dist_{ano}',
  DIST_FORA: 50000,
  DIST_INUNDADO_M: 0,
  ESCALA: 250,
  PASTA_DRIVE: 'BAP_herbaceo',
  EXPORTAR_TABELAS: true,
  EXPORTAR_UNIDADE: false,
  ASSET_UNIDADE: 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/COLLECTION_00/PANTANAL_GRASSLAND/BAP_unidade_inundacao_v1'
};

var bap = ee.FeatureCollection(U.ASSET_BAP);
var regiao = bap.union(1).geometry();
var DENTRO = ee.Image(0).paint(bap, 1).eq(1).selfMask();
var c11 = ee.Image(U.C11);
var anos = []; for (var a = U.ANOS[0]; a <= U.ANOS[1]; a++) anos.push(a);
var nAnos = anos.length;
function cls(ano) { return c11.select('classification_' + ano); }
function noConj(c) { var m = ee.Image(0); U.CONJUNTO.forEach(function (k) { m = m.or(c.eq(k)); }); return m; }
// código compacto: 1..4 = posição no CONJUNTO, 0 = outra
function codigo(c) {
  var r = ee.Image(0);
  U.CONJUNTO.forEach(function (k, i) { r = r.where(c.eq(k), i + 1); });
  return r;
}
function distAno(ano) {
  return ee.Image(U.INUND_DIST).select([U.DIST_PADRAO.replace('{ano}', String(Math.min(Math.max(ano, 1985), 2025)))])
    .toFloat().unmask(U.DIST_FORA);
}

// ---- contagens por pixel
var nConj = ee.Image(0), trocas = ee.Image(0), porClasse = {};
U.CONJUNTO.forEach(function (k) { porClasse[k] = ee.Image(0); });
anos.forEach(function (ano, i) {
  var c = cls(ano);
  nConj = nConj.add(noConj(c));
  U.CONJUNTO.forEach(function (k) { porClasse[k] = porClasse[k].add(c.eq(k)); });
  if (i > 0) {
    var c0 = cls(anos[i - 1]);
    trocas = trocas.add(noConj(c).and(noConj(c0)).and(c.neq(c0)));
  }
});
var nDistintas = ee.Image(0);
U.CONJUNTO.forEach(function (k) { nDistintas = nDistintas.add(porClasse[k].gt(0)); });
var dominante = ee.Image(0), maxN = ee.Image(-1);
U.CONJUNTO.forEach(function (k) { dominante = dominante.where(porClasse[k].gt(maxN), k); maxN = maxN.max(porClasse[k]); });

var sempre = nConj.gte(Math.ceil(U.MIN_FRAC_CONJUNTO * nAnos));
var unidade = ee.Image(0)
  .where(nConj.gt(0), 3)                                   // entra e sai do conjunto
  .where(sempre.and(nDistintas.eq(1)), 1)                  // sempre no conjunto, uma classe só
  .where(sempre.and(nDistintas.gte(2)), 2)                 // sempre no conjunto e alterna: unidade dinâmica
  .rename('unidade').updateMask(DENTRO);

// ---- faixas de frequência: 0 = nunca alagou; 1–5 = quintis da frequência > 0
var freq = ee.Image(U.INUND_FREQ).select(0).toFloat().unmask(0).rename('freq');
var qs = freq.updateMask(freq.gt(0)).updateMask(DENTRO).reduceRegion({
  reducer: ee.Reducer.percentile([20, 40, 60, 80]), geometry: regiao, scale: U.ESCALA, maxPixels: 1e13, tileScale: 4});
print('Quintis da frequência de inundação (> 0):', qs);
var q = ['freq_p20', 'freq_p40', 'freq_p60', 'freq_p80'].map(function (b) { return ee.Number(qs.get(b)); });
var faixa = ee.Image(0).where(freq.gt(0), 1).where(freq.gt(q[0]), 2).where(freq.gt(q[1]), 3)
  .where(freq.gt(q[2]), 4).where(freq.gt(q[3]), 5).rename('faixa').updateMask(DENTRO);

// ════════════════════════════════════════════════════════════════════════
// TABELA 1 · POR FAIXA DE FREQUÊNCIA
// ════════════════════════════════════════════════════════════════════════
var km2 = ee.Image.pixelArea().divide(1e6);
var bandasF = ee.Image.cat([
  km2.rename('km2_total'),
  km2.updateMask(nConj.gt(0)).rename('km2_algum_ano_no_conjunto'),
  km2.updateMask(unidade.eq(1)).rename('km2_estavel'),
  km2.updateMask(unidade.eq(2)).rename('km2_dinamica'),
  km2.updateMask(unidade.eq(3)).rename('km2_entra_sai')
].concat(U.CONJUNTO.map(function (k) {
  return km2.updateMask(nConj.gt(0).and(dominante.eq(k))).rename('km2_dominante_' + k);
})));
var nomesF = bandasF.bandNames();
var gF = ee.List(bandasF.unmask(0).addBands(faixa).updateMask(DENTRO).reduceRegion({
  reducer: ee.Reducer.sum().repeat(nomesF.size()).group({groupField: nomesF.size(), groupName: 'faixa'}),
  geometry: regiao, scale: U.ESCALA, maxPixels: 1e13, tileScale: 8}).get('groups'));
var trocasMed = ee.List(trocas.updateMask(nConj.gt(0)).addBands(faixa).updateMask(DENTRO).reduceRegion({
  reducer: ee.Reducer.mean().group({groupField: 1, groupName: 'faixa'}),
  geometry: regiao, scale: U.ESCALA, maxPixels: 1e13, tileScale: 8}).get('groups'));
var trocasDict = ee.Dictionary.fromLists(
  trocasMed.map(function (d) { return ee.Number(ee.Dictionary(d).get('faixa')).format('%d'); }),
  trocasMed.map(function (d) { return ee.Dictionary(d).get('mean'); }));
var tabFaixas = ee.FeatureCollection(gF.map(function (d) {
  d = ee.Dictionary(d);
  var f = ee.Number(d.get('faixa')).int();
  return ee.Feature(null, ee.Dictionary.fromLists(nomesF, ee.List(d.get('sum')))
    .set('faixa', f).set('trocas_medias', trocasDict.get(f.format('%d'), -1)));
})).sort('faixa');

// ════════════════════════════════════════════════════════════════════════
// TABELA 2 · TRANSIÇÕES ANO A ANO POR FAIXA
// ════════════════════════════════════════════════════════════════════════
var rot = ['outra'].concat(U.CONJUNTO.map(String));
var tabTrans = ee.FeatureCollection(anos.slice(1).map(function (ano, i) {
  var cod = faixa.multiply(100).add(codigo(cls(anos[i])).multiply(10)).add(codigo(cls(ano))).rename('cod');
  var h = ee.Dictionary(km2.addBands(cod).updateMask(DENTRO).updateMask(noConj(cls(anos[i])).or(noConj(cls(ano))))
    .reduceRegion({reducer: ee.Reducer.sum().group({groupField: 1, groupName: 'cod'}),
                   geometry: regiao, scale: U.ESCALA, maxPixels: 1e13, tileScale: 8}));
  return ee.FeatureCollection(ee.List(h.get('groups')).map(function (d) {
    d = ee.Dictionary(d);
    var c = ee.Number(d.get('cod')).int();
    return ee.Feature(null, {ano_de: anos[i], ano_para: ano, faixa: c.divide(100).floor().int(),
      de: ee.List(rot).get(c.mod(100).divide(10).floor().int()), para: ee.List(rot).get(c.mod(10).int()), km2: d.get('sum')});
  }));
})).flatten();

// ════════════════════════════════════════════════════════════════════════
// TABELA 3 · POR ANO, DENTRO DA UNIDADE (estável + dinâmica): classe × área alagada
// ════════════════════════════════════════════════════════════════════════
var naUnidade = unidade.eq(1).or(unidade.eq(2));
var tabAnual = ee.FeatureCollection(anos.map(function (ano) {
  var c = cls(ano), alag = distAno(ano).lte(U.DIST_INUNDADO_M);
  var bs = U.CONJUNTO.map(function (k) { return km2.updateMask(c.eq(k)).rename('km2_' + k); })
    .concat([km2.updateMask(alag).rename('km2_alagado_no_ano')]);
  var s = ee.Image.cat(bs).updateMask(naUnidade).updateMask(DENTRO)
    .reduceRegion({reducer: ee.Reducer.sum(), geometry: regiao, scale: U.ESCALA, maxPixels: 1e13, tileScale: 8});
  return ee.Feature(null, s).set('ano', ano);
}));

// ════════════════════════════════════════════════════════════════════════
// SAÍDAS
// ════════════════════════════════════════════════════════════════════════
if (U.EXPORTAR_TABELAS) {
  [[tabFaixas, 'unid_faixas'], [tabTrans, 'unid_transicoes'], [tabAnual, 'unid_anual']].forEach(function (t) {
    Export.table.toDrive({collection: t[0], description: t[1], folder: U.PASTA_DRIVE, fileNamePrefix: t[1], fileFormat: 'CSV'});
  });
  print('Tarefas de tabela: unid_faixas, unid_transicoes, unid_anual (aba Tasks; CSV em ' + U.PASTA_DRIVE + ')');
} else {
  print('Por faixa de frequência:', tabFaixas);
  print('Por ano na unidade:', tabAnual);
}

Map.setOptions('SATELLITE');
Map.centerObject(bap, 7);
Map.addLayer(unidade.selfMask(), {min: 1, max: 3, palette: ['#4575b4', '#d73027', '#fee090']},
  'Unidade: 1 estável (azul) · 2 dinâmica (vermelho) · 3 entra e sai (amarelo)');
Map.addLayer(trocas.updateMask(nConj.gt(0)).updateMask(DENTRO), {min: 0, max: 6, palette: ['#ffffcc', '#fd8d3c', '#800026']},
  'Trocas entre 33/11/12/7 (' + U.ANOS[0] + '–' + U.ANOS[1] + ')', false);
Map.addLayer(dominante.updateMask(nConj.gt(0)).updateMask(DENTRO),
  {min: 7, max: 33, palette: ['#228c70', '#519799', '#86b074', '#2532e4']}, 'Classe dominante no conjunto', false);
Map.addLayer(faixa, {min: 0, max: 5, palette: ['#ffffff', '#c6dbef', '#6baed6', '#2171b5', '#08519c', '#08306b']},
  'Faixa de frequência (0 nunca; 1–5 quintis)', false);
Map.addLayer(bap.style({color: 'ffffff', fillColor: '00000000', width: 1.5}), {}, 'BAP');

if (U.EXPORTAR_UNIDADE) {
  var img = ee.Image.cat([unidade, faixa, trocas.rename('trocas'), nConj.rename('n_anos_conjunto'),
                          dominante.rename('dominante')].concat(U.CONJUNTO.map(function (k) { return porClasse[k].rename('n_' + k); })))
    .toUint8().updateMask(DENTRO)
    .set({anos: U.ANOS[0] + '-' + U.ANOS[1], conjunto: U.CONJUNTO.join(','), min_frac: U.MIN_FRAC_CONJUNTO});
  Export.image.toAsset({image: img, description: 'BAP_unidade_inundacao_v1', assetId: U.ASSET_UNIDADE,
    region: regiao.bounds(1), scale: 30, crs: 'EPSG:4326', maxPixels: 1e13, pyramidingPolicy: {'.default': 'mode'}});
}
