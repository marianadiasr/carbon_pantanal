// ════════════════════════════════════════════════════════════════════════
// PANTANAL — ESTATÍSTICAS ANUAIS DA BIOMASSA INTEGRADA (lenhoso + herbáceo), 2013–2025
//
// Mesma integração do visualizador v07 (prevalência ±JANELA anos do C11):
//   w = anos em floresta/savana ÷ anos em floresta/savana/herbáceo
//   integrada = w·lenhoso + (1−w)·herbáceo
//   lenhoso: floresta e savana ponderados pelos anos em cada classe (C4 e C2)
//   herbáceo: agb_herb_final (unidade de inundação + classes), completado por agb_herb_area
//
// Recorte: só o Pantanal (bioma IBGE, pelo raster de biomas do MapBiomas, ou uma feição do asset).
// Saída: uma tarefa por ano (rodam em paralelo), CSV na pasta PASTA_DRIVE, uma linha por classe
// do C11 do ano (+ linha 'total'):
//   area_km2, area_mistura_km2 (0<w<1), e para cada fluxo (C4, C2):
//   AGB_<f>_Mt, C_<f>_MtC, media_<f>_Mg_ha, lenhoso_<f>_Mt (parcela w·lenhoso), herbaceo_Mt (parcela (1−w)·herbáceo),
//   p10/p50/p90 da integrada C4 (Mg/ha).
// ════════════════════════════════════════════════════════════════════════

var E = {
  ASSET_BAP: 'projects/ee-arcplan/assets/bap_pantanal_planalto',
  C11: 'projects/mapbiomas-public/assets/brazil/lulc/collection11/mapbiomas_brazil_collection11_coverage_v3',

  // ---- recorte do Pantanal
  RECORTE: 'bioma',                 // 'bioma' (raster de biomas do MapBiomas) ou 'feicao' (feição do asset da BAP)
  BIOMA_RASTER: 'projects/mapbiomas-workspace/AUXILIAR/bioma25_uf24_30m',   // valor = bioma×100 + UF
  BIOMA_COD: 6,                     // código IBGE do Pantanal
  FEICAO_PROP: null,                // 'feicao': nome da propriedade (ex.: 'regiao') ...
  FEICAO_VALOR: 'Pantanal',         // ... e o valor que marca o Pantanal

  SERIES: {
    C4: 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/COLLECTION_00/PANTANAL_FOREST/BAP_AGBD_C4_V2',
    C2: 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/COLLECTION_00/PANTANAL_FOREST/BAP_AGBD_C2_V4'
  },
  FATOR_SAIDA: 10,
  COL_HERB: 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/COLLECTION_00/PANTANAL_GRASSLAND/BAP_AGB_HERB_V1',
  FATOR_HERB: 100,
  FRACAO_C: 0.47,
  JANELA: 2,
  CLASSES_HERB: [11, 12, 15, 33],
  CLASSES_LINHA: [3, 4, 11, 12, 15, 33],   // classes com linha própria; o resto vira 'outras'
  ANOS: [2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025],
  ESCALA: 250,                      // 250 m para totais; 100 m é mais exato e mais lento
  PASTA_DRIVE: 'BAP_pantanal'
};

var c11 = ee.Image(E.C11);
function cls(ano) { return c11.select('classification_' + Math.min(ano, 2025)); }
function existe(id) { try { ee.data.getAsset(id); return true; } catch (e) { return false; } }

// ---- recorte
var bap = ee.FeatureCollection(E.ASSET_BAP);
var PANT, regiao;
if (E.RECORTE === 'feicao') {
  if (!E.FEICAO_PROP) {
    print('Defina FEICAO_PROP/FEICAO_VALOR. Propriedades da 1ª feição do asset:', bap.first().toDictionary());
    throw new Error('FEICAO_PROP vazio');
  }
  var fc = bap.filter(ee.Filter.eq(E.FEICAO_PROP, E.FEICAO_VALOR));
  regiao = fc.union(1).geometry();
  PANT = ee.Image(0).paint(fc, 1).eq(1).selfMask();
} else {
  var bio = ee.Image(E.BIOMA_RASTER).divide(100).int();
  PANT = bio.eq(E.BIOMA_COD).selfMask().updateMask(ee.Image(0).paint(bap, 1).eq(1));
  regiao = bap.union(1).geometry();
}
print('Área do recorte (km²; Pantanal IBGE ≈ 150 mil):',
  ee.Image.pixelArea().divide(1e6).updateMask(PANT).reduceRegion({reducer: ee.Reducer.sum(), geometry: regiao,
    scale: 1000, maxPixels: 1e13, tileScale: 4}).get('area'));

// ---- séries
var FLUXOS = Object.keys(E.SERIES).filter(function (k) {
  var ok = existe(E.SERIES[k]); if (!ok) print('[AVISO] coleção ausente, fluxo ignorado:', k, E.SERIES[k]); return ok;
});
var anosSerie = {};
FLUXOS.forEach(function (k) { anosSerie[k] = ee.ImageCollection(E.SERIES[k]).aggregate_array('ano').getInfo(); });
var bandasHerb = ee.Image(ee.ImageCollection(E.COL_HERB).first()).bandNames().getInfo();
var anosHerb = ee.ImageCollection(E.COL_HERB).aggregate_array('ano').getInfo();

function bandaSerie(k, ano, b) {
  if (anosSerie[k].indexOf(ano) < 0) return ee.Image(0).selfMask().rename('v').toFloat();
  return ee.Image(ee.ImageCollection(E.SERIES[k]).filter(ee.Filter.eq('ano', ano)).first())
    .select(b).divide(E.FATOR_SAIDA).rename('v').toFloat();
}
function herbPix(ano) {
  if (anosHerb.indexOf(ano) < 0) return ee.Image(0).rename('v').toFloat();
  var im = ee.Image(ee.ImageCollection(E.COL_HERB).filter(ee.Filter.eq('ano', ano)).first());
  var bs = ['agb_herb_area', 'agb_herb_final'].filter(function (b) { return bandasHerb.indexOf(b) >= 0; });
  if (!bs.length) bs = ['agb_herb'];
  return ee.ImageCollection(bs.map(function (b) { return im.select(b).divide(E.FATOR_HERB).rename('v').toFloat(); }))
    .mosaic().unmask(0).rename('v');
}
function conta(ano) {
  var a0 = Math.max(2013, ano - E.JANELA), a1 = Math.min(2025, ano + E.JANELA);
  var nF = ee.Image(0), nS = ee.Image(0), nH = ee.Image(0);
  for (var a = a0; a <= a1; a++) {
    var c = cls(a), h = ee.Image(0);
    E.CLASSES_HERB.forEach(function (k) { h = h.or(c.eq(k)); });
    nF = nF.add(c.eq(3)); nS = nS.add(c.eq(4)); nH = nH.add(h);
  }
  return {nF: nF, nS: nS, nH: nH};
}

// ---- estatísticas de um ano
function estatAno(ano) {
  var n = conta(ano), nL = n.nF.add(n.nS), tot = nL.add(n.nH);
  var w = nL.divide(tot.max(1)).updateMask(tot.gt(0));
  var H = herbPix(ano);
  var ha = ee.Image.pixelArea().divide(1e4);
  var bandas = [ha.rename('ha'), ha.updateMask(w.gt(0).and(w.lt(1))).unmask(0).rename('ha_mistura'),
                H.multiply(ee.Image(1).subtract(w)).multiply(ha).rename('herb_Mg')];
  var intC4 = null;
  FLUXOS.forEach(function (k) {
    var F = bandaSerie(k, ano, 'agbd_floresta').unmask(0), S = bandaSerie(k, ano, 'agbd_savana').unmask(0);
    var w3 = n.nF.divide(nL.max(1));
    var W = F.multiply(w3).add(S.multiply(ee.Image(1).subtract(w3)));
    var len = W.multiply(w), integ = len.add(H.multiply(ee.Image(1).subtract(w)));
    if (k === 'C4' || intC4 === null) intC4 = integ;
    bandas.push(integ.multiply(ha).rename('int_' + k + '_Mg'), len.multiply(ha).rename('len_' + k + '_Mg'));
  });
  var img = ee.Image.cat(bandas).updateMask(PANT).updateMask(w.mask());
  var nomes = img.bandNames();
  // grupo = classe do C11 do ano (as que não estão em CLASSES_LINHA viram 0 = 'outras')
  var c = cls(ano), grp = ee.Image(0);
  E.CLASSES_LINHA.forEach(function (k) { grp = grp.where(c.eq(k), k); });
  function soma(geomGrp) {
    return img.addBands(geomGrp).reduceRegion({
      reducer: ee.Reducer.sum().repeat(nomes.size()).group({groupField: nomes.size(), groupName: 'classe'}),
      geometry: regiao, scale: E.ESCALA, maxPixels: 1e13, tileScale: 8}).get('groups');
  }
  var gr = ee.List(soma(grp.rename('g'))).cat(ee.List(soma(ee.Image(-1).rename('g'))));   // −1 = total
  var pct = ee.List(intC4.updateMask(PANT).addBands(grp.rename('g')).reduceRegion({
    reducer: ee.Reducer.percentile([10, 50, 90]).group({groupField: 1, groupName: 'classe'}),
    geometry: regiao, scale: E.ESCALA, maxPixels: 1e13, tileScale: 8}).get('groups'));
  var pctDict = ee.Dictionary.fromLists(pct.map(function (d) { return ee.Number(ee.Dictionary(d).get('classe')).format('%d'); }), pct);
  return ee.FeatureCollection(gr.map(function (d) {
    d = ee.Dictionary(d);
    var cl = ee.Number(d.get('classe')).int();
    var v = ee.Dictionary.fromLists(nomes, ee.List(d.get('sum')));
    var haT = ee.Number(v.get('ha'));
    var props = ee.Dictionary({ano: ano,
      classe: ee.Algorithms.If(cl.eq(-1), 'total', ee.Algorithms.If(cl.eq(0), 'outras', cl.format('%d'))),
      area_km2: haT.divide(100), area_mistura_km2: ee.Number(v.get('ha_mistura')).divide(100),
      herbaceo_Mt: ee.Number(v.get('herb_Mg')).divide(1e6)});
    FLUXOS.forEach(function (k) {
      var mg = ee.Number(v.get('int_' + k + '_Mg'));
      props = props.set('AGB_' + k + '_Mt', mg.divide(1e6)).set('C_' + k + '_MtC', mg.multiply(E.FRACAO_C).divide(1e6))
        .set('media_' + k + '_Mg_ha', mg.divide(haT.max(1e-9)))
        .set('lenhoso_' + k + '_Mt', ee.Number(v.get('len_' + k + '_Mg')).divide(1e6));
    });
    var p = ee.Dictionary(pctDict.get(cl.format('%d'), ee.Dictionary({})));
    props = props.set('p10_int_Mg_ha', p.get('p10', -1)).set('p50_int_Mg_ha', p.get('p50', -1)).set('p90_int_Mg_ha', p.get('p90', -1));
    return ee.Feature(null, props);
  }));
}

E.ANOS.forEach(function (ano) {
  var nome = 'pant_estat_' + ano;
  Export.table.toDrive({collection: estatAno(ano), description: nome, folder: E.PASTA_DRIVE,
                        fileNamePrefix: nome, fileFormat: 'CSV'});
});
print('Fluxos:', FLUXOS, '| ' + E.ANOS.length + ' tarefas pant_estat_<ano> na aba Tasks (rodam em paralelo).',
      'Percentis: integrada ' + (FLUXOS.indexOf('C4') >= 0 ? 'C4' : FLUXOS[0]) + '; na linha total os percentis ficam −1.');

Map.centerObject(bap, 7);
Map.addLayer(PANT, {palette: ['#2166ac']}, 'Recorte: Pantanal', true, 0.5);
Map.addLayer(bap.style({color: 'ffffff', fillColor: '00000000', width: 1.5}), {}, 'BAP');
