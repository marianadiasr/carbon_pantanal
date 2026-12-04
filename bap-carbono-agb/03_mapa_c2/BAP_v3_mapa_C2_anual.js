// ════════════════════════════════════════════════════════════════════════
// BAP v3 — MAPAS ANUAIS DE AGBD (Mg/ha) PELO FLUXO C2, 2015–2025, SEM MÁSCARA
//
// C2 = RF do IFN com a predição do B (RF do GEDI) como covariável a mais ('predB').
//   · B: treinado com os disparos GEDI de 2019–2024 (covariáveis do ano de cada disparo);
//   · C2: treinado com as parcelas do IFN (covariáveis de 2018) + predB nas parcelas;
//   · para cada ano t: stack v3(t) -> predB(t) -> C2(t).
//
// SEM máscara de classe: com MODO 'classe', a imagem de cada ano tem as duas versões
// aplicadas em todo pixel, para você mascarar depois:
//   agbd_floresta  (modelos treinados em floresta)   predB_floresta
//   agbd_savana    (modelos treinados em savana)      predB_savana
//   classe_c11     (MapBiomas C11 do ano, para mascarar/compor)
// Com MODO 'unico' sai uma banda agbd (modelo único com a variável 'savana').
// Fora de floresta e savana os valores são extrapolação: os modelos nunca viram pastagem,
// agricultura etc.
//
// ANTES DE RODAR
//   1) Rode o notebook BAP_v3_C2_anual.ipynb até a célula 12.
//   2) Suba treino_IFN_v3.csv e treino_GEDI_v3.csv como table assets com X = lon, Y = lat.
//   3) Cole DUAN e COV impressos pela célula 12 em M.DUAN e M.COV.
//   4) DESTINO 'asset': crie antes a ImageCollection vazia em M.COLECAO_SAIDA
//      (Assets > NEW > Image collection).
// ════════════════════════════════════════════════════════════════════════

var M = {
  ASSET_BAP: 'projects/ee-arcplan/assets/bap_pantanal_planalto',
  BUFFER_M: 5000,
  REGIAO: 'bap',                  // 'bap' ou 'buffer' (BAP + 5 km) para os mapas
  TREINO_IFN: 'projects/ee-arcplan-df/assets/treino_IFN_v3',
  TREINO_GEDI: 'projects/ee-arcplan-df/assets/treino_GEDI_v3',

  ANOS: [2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025],
  MODO: 'classe',                 // 'classe' (bandas floresta e savana) ou 'unico'
  CLASSES: [3, 4],

  // colados da célula 12 do notebook
  COV: [],                        // lista de covariáveis; vazia = usa as colunas do treino que existem no stack
  DUAN: {'B_classe': {'3': 1, '4': 1}, 'B_unico': 1, 'C2_classe': {'3': 1, '4': 1}, 'C2_unico': 1},

  RF: {numberOfTrees: 200, minLeafPopulation: 5, variablesPerSplit: 10, bagFraction: 0.632},
  SEED: 2021,

  ESCALA: 30,
  FATOR_SAIDA: 10,                // UInt16 com 0,1 Mg/ha
  EXPORTAR: false,
  DESTINO: 'asset',               // 'asset' (ImageCollection) ou 'drive'
  COLECAO_SAIDA: 'projects/ee-arcplan-df/assets/BAP_AGBD_C2_v3',
  PASTA_DRIVE: 'BAP_v3_mapas',
  ANO_PREVIA: 2018
};

var bap = ee.FeatureCollection(M.ASSET_BAP);
// union(): dissolve as feições (o asset tem partes que se sobrepõem; pintar a geometria juntada sem
// dissolver preenche pela regra par-ímpar e só sobram as bordas)
var bapGeom = bap.union(1).geometry();
var regiao = M.REGIAO === 'buffer' ? bapGeom.buffer(M.BUFFER_M, 100) : bapGeom;
var DENTRO = ee.Image(0).paint(ee.FeatureCollection([ee.Feature(regiao)]), 1).eq(1).selfMask();
// ════════════════════════════════════════════════════════════════════════
// STACK DE COVARIÁVEIS v3 (o mesmo bloco está no script de amostras e no de mapas)
// ════════════════════════════════════════════════════════════════════════
// Escolhas (ver avaliação de covariáveis da v2):
//  · HLS só Landsat (HLSL30), série 2015–2025 consistente; ano sem dado preenchido com
//    a janela ano−1..ano+1.
//  · fora: SAVI (ρ ≥ 0,98 com EVI), BSI (ρ ≥ 0,99 com NDMI), BAI (não ajudou), medianas
//    da seca (ρ ≥ 0,95 com p10), RVI (ρ 0,99 com HV/HH), clima do ano (vira ruído
//    interanual no mapa; fica só a climatologia).
//  · novos: NBR (fogo), SWIR1/NIR p50, elevação, declividade, HAND MERIT,
//    MapBiomas Fogo, inundação (assets da Mariana), altura do dossel (opcional, estática).
//  · v3.1 (ideias do código da equipe MA/Pampa): frações de mistura espectral do HLS
//    (GV, NPV, solo, sombra) e NDFI, como o mosaico MapBiomas; curvatura e TPI em 2 escalas
//    sobre o DEM suavizado; pedregosidade do MapBiomas Solo (opcional, estática).
var STK = {
  HLS_JANELA_FALTA: 1,          // anos para cada lado usados para preencher falhas
  HLS_ANO_MIN: 2013,            // primeiro ano do HLSL30 v002 (abr/2013)
  PALSAR_ANOS: [2015, 2023],    // SAR_EPOCH vai de 2015 a 2023: fora disso usa o ano mais próximo
  FOGO: 'projects/mapbiomas-public/assets/brazil/fire/collection5/' +
        'mapbiomas_fire_collection5_annual_burned_coverage_v1',   // bandas burned_coverage_AAAA
  FOGO_ANOS: [1985, 2025],
  FOGO_JANELA: 10,              // frequência de fogo nos últimos N anos (inclui o ano)
  CLIMA_ANOS: [1995, 2024],     // climatologia ERA5-Land
  // inundação: deixe asset '' para não usar. banda: nome/índice; se ANUAL, banda = PADRAO com {ano}
  INUND_DIST: {asset: 'projects/mapbiomas-brazil/assets/LAND-COVER/COLLECTION-11/GENERAL/SAMPLES/PANTANAL/mensal/Pant_dist_horizontal_inundado_1985_2025',
               banda: 0, anual: true, padrao: 'dist_{ano}'},
  INUND_FREQ: {asset: 'projects/mapbiomas-brazil/assets/LAND-COVER/COLLECTION-11/GENERAL/SAMPLES/PANTANAL/mensal/Pant_freq_acumulada_1985_2025',
               banda: 0, anual: false, padrao: 'freq_acum_inundado'},
  // Os assets de inundação cobrem o Pantanal; fora deles (planalto) o pixel vem vazio e a amostra
  // cairia por "covariável faltando". Fora da cobertura: distância = INUND_DIST_FORA e frequência = 0.
  // O notebook usa os MESMOS valores para preencher CSVs antigos.
  INUND_DIST_FORA: 50000,
  INUND_FREQ_FORA: 0,
  ALTURA_DOSSEL: 'users/nlang/ETH_GlobalCanopyHeight_2020_10m_v1',  // '' para não usar
  RELEVO_ESCALAS: [3, 9],       // curvatura (janela, px) e TPI (raio, px): ~90/270 m e ~210/570 m
  PEDREGOSIDADE: true,          // MapBiomas Solo col. 3, profundidade até rocha/pedras 50 e 90 cm
  SOLO_BASE: 'projects/mapbiomas-public/assets/brazil/soil/collection3/'
};
// endmembers do MapBiomas/Souza et al. (2005), reflectância 0–1: Blue, Green, Red, NIR, SWIR1, SWIR2
var ENDM = {
  GV:    [0.0500, 0.0900, 0.0400, 0.6100, 0.3000, 0.1000],
  NPV:   [0.1400, 0.1700, 0.2200, 0.3000, 0.5500, 0.3000],
  Soil:  [0.2000, 0.3000, 0.3400, 0.5800, 0.6000, 0.5800],
  Cloud: [0.9000, 0.9600, 0.8000, 0.7800, 0.7200, 0.6500]
};
var LULC_ASSET = 'projects/mapbiomas-public/assets/brazil/lulc/collection11/' +
                 'mapbiomas_brazil_collection11_coverage_v3';
var lulcAll = ee.Image(LULC_ASSET);

function hlsL30(aoi, ini, fim) {
  return ee.ImageCollection('NASA/HLS/HLSL30/v002').filterBounds(aoi).filterDate(ini, fim)
    .select(['B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'Fmask'],
            ['Blue', 'Green', 'Red', 'NIR', 'SWIR1', 'SWIR2', 'Fmask'])
    .map(function (img) {
      var qa = img.select('Fmask');
      var ok = qa.bitwiseAnd(1 << 1).eq(0).and(qa.bitwiseAnd(1 << 2).eq(0))
        .and(qa.bitwiseAnd(1 << 3).eq(0));                       // nuvem, adjacente, sombra
      var b = {Blue: img.select('Blue'), Red: img.select('Red'), NIR: img.select('NIR')};
      // mistura espectral (frações 0–1); sombra = 1 − soma; NDFI como no mosaico MapBiomas
      var fr = img.select(['Blue', 'Green', 'Red', 'NIR', 'SWIR1', 'SWIR2'])
        .unmix([ENDM.GV, ENDM.NPV, ENDM.Soil, ENDM.Cloud]).max(0)
        .rename(['GV', 'NPV', 'Soil', 'Cloud']);
      var somaF = fr.select(['GV', 'NPV', 'Soil']).reduce(ee.Reducer.sum());
      var shade = ee.Image(1).subtract(somaF).max(0).rename('Shade');
      var gvs = fr.select('GV').divide(ee.Image(1).subtract(shade).max(0.01));
      var ndfi = gvs.subtract(fr.select('NPV').add(fr.select('Soil')))
        .divide(gvs.add(fr.select('NPV')).add(fr.select('Soil')).max(0.01)).rename('NDFI');
      return img.updateMask(ok).addBands(fr.select(['GV', 'NPV', 'Soil'])).addBands([shade, ndfi]).addBands([
        img.normalizedDifference(['NIR', 'Red']).rename('NDVI'),
        img.expression('2.5 * ((NIR - Red) / (NIR + 6 * Red - 7.5 * Blue + 1))', b).rename('EVI'),
        img.normalizedDifference(['NIR', 'SWIR1']).rename('NDMI'),
        img.normalizedDifference(['NIR', 'SWIR2']).rename('NBR')
      ]);
    });
}

function hlsResumo(col) {
  var idx = ['NDVI', 'EVI', 'NDMI', 'NBR'];
  var p = col.select(idx).reduce(ee.Reducer.percentile([10, 50, 90]));
  var med = col.select(['NIR', 'SWIR1']).median();
  return ee.Image.cat([
    p.select(['NDVI_p10', 'NDVI_p50', 'NDVI_p90']),
    p.select('NDVI_p90').subtract(p.select('NDVI_p10')).rename('NDVI_amp'),
    p.select(['EVI_p50', 'EVI_p90']),
    p.select(['NDMI_p10', 'NDMI_p50', 'NDMI_p90']),
    p.select('NDMI_p90').subtract(p.select('NDMI_p10')).rename('NDMI_amp'),
    p.select('NBR_p50'),
    p.select('NBR_p90').subtract(p.select('NBR_p10')).rename('NBR_amp'),
    med.select('NIR').rename('NIR_p50'), med.select('SWIR1').rename('SWIR1_p50'),
    col.select(['GV', 'NPV', 'Soil', 'Shade', 'NDFI']).median()
      .rename(['GV_p50', 'NPV_p50', 'Soil_p50', 'Shade_p50', 'NDFI_p50'])
  ]);
}
// frações na seca (jul–set): NPV e solo separam savana rala de campo seco
function hlsSeca(aoi, ano) {
  return hlsL30(aoi, ano + '-07-01', ano + '-10-01').select(['GV', 'NPV', 'Soil', 'NDFI']).median()
    .rename(['GV_seca', 'NPV_seca', 'Soil_seca', 'NDFI_seca']);
}

function stackHLSv3(aoi, ano) {
  var doAno = hlsResumo(hlsL30(aoi, ano + '-01-01', (ano + 1) + '-01-01'));
  var j = STK.HLS_JANELA_FALTA;
  var janela = hlsResumo(hlsL30(aoi, (ano - j) + '-01-01', (ano + j + 1) + '-01-01'));
  var seca = hlsSeca(aoi, ano);
  var secas = [];
  // HLSL30 começa em abr/2013: anos sem dado não entram (uma imagem sem bandas na coleção
  // fazia a mediana sair sem bandas e o unmask falhar em 2013)
  for (var a = Math.max(ano - j, STK.HLS_ANO_MIN); a <= ano + j; a++) secas.push(hlsSeca(aoi, a));
  var secaJan = ee.ImageCollection(secas).median();
  return doAno.unmask(janela).addBands(seca.unmask(secaJan));
}

function stackPALSARv3(aoi, ano) {
  var a = Math.min(Math.max(ano, STK.PALSAR_ANOS[0]), STK.PALSAR_ANOS[1]);
  var med = ee.ImageCollection('JAXA/ALOS/PALSAR/YEARLY/SAR_EPOCH')
    .filterBounds(aoi).filter(ee.Filter.calendarRange(a, a, 'year'))
    .select(['HH', 'HV']).map(function (im) { return im.updateMask(im.gt(0)); }).median();
  var hh = med.select('HH').pow(2).log10().multiply(10).subtract(83).rename('HH_db');
  var hv = med.select('HV').pow(2).log10().multiply(10).subtract(83).rename('HV_db');
  return ee.Image.cat([hh, hv, hv.subtract(hh).rename('HV_HH_ratio')])   // razão em dB = diferença
    .focal_mean(3, 'square', 'pixels');
}

function stackTerreno() {
  var dem = ee.Image('NASA/NASADEM_HGT/001').select('elevation').rename('elev_m');
  // NASADEM (SRTM) é modelo de superfície: em floresta pega o dossel, então declividade,
  // curvatura e TPI saem do DEM suavizado (3x3), como no código da equipe MA/Pampa
  var demS = dem.focal_mean(1, 'square', 'pixels');
  var bandas = [dem, ee.Terrain.slope(demS).rename('declividade')];
  var lap = ee.Kernel.laplacian8(1, false);
  STK.RELEVO_ESCALAS.forEach(function (k) {
    var dk = k > 1 ? dem.focal_mean((k - 1) / 2, 'square', 'pixels') : dem;
    bandas.push(dk.convolve(lap).divide(3 * 30 * 30).multiply(100).rename('curv_' + k));   // 1/100 m; + = côncavo
    bandas.push(demS.subtract(dem.focal_mean(k, 'circle', 'pixels')).rename('tpi_' + k));   // m; + = topo
  });
  bandas.push(ee.Image('MERIT/Hydro/v1_0_1').select('hnd').rename('HAND_m'));
  if (STK.PEDREGOSIDADE) {
    var ped = STK.SOLO_BASE + 'mapbiomas_brazil_collection3_soil_stoniness_v2/';
    bandas.push(ee.Image(ped + 'soil_depth_stoniness_50_v2').select('soil_depth_stoniness').rename('stoniness50_cm'));
    bandas.push(ee.Image(ped + 'soil_depth_stoniness_90_v2').select('soil_depth_stoniness').rename('stoniness90_cm'));
  }
  return ee.Image.cat(bandas);
}

function stackFogo(ano) {
  var fogo = ee.Image(STK.FOGO);
  var aT = Math.min(ano, STK.FOGO_ANOS[1]);
  function q(y) { return fogo.select('burned_coverage_' + y).unmask(0).gt(0); }
  var freq = ee.Image(0);
  for (var y = aT - STK.FOGO_JANELA + 1; y <= aT; y++) freq = freq.add(q(y));
  var ultimo = ee.Image(0);
  for (var y2 = STK.FOGO_ANOS[0]; y2 <= aT; y2++) ultimo = ultimo.where(q(y2), y2);
  var desde = ee.Image(ano).subtract(ultimo).where(ultimo.eq(0), 41).min(41);
  return ee.Image.cat([q(aT).rename('fogo_ano'), freq.rename('fogo_freq_10a'),
                       desde.rename('anos_desde_fogo')]).toFloat();
}

function stackClimaClim(aoi) {
  var era = ee.ImageCollection('ECMWF/ERA5_LAND/MONTHLY_AGGR').filterBounds(aoi)
    .filter(ee.Filter.calendarRange(STK.CLIMA_ANOS[0], STK.CLIMA_ANOS[1], 'year'));
  var cwd = era.map(function (im) {
    var p = im.select('total_precipitation_sum').multiply(1000);
    var e = im.select('potential_evaporation_sum').abs().multiply(1000);
    return e.subtract(p).max(0).rename('cwd');
  });
  var nAnos = STK.CLIMA_ANOS[1] - STK.CLIMA_ANOS[0] + 1;
  return ee.Image.cat([
    cwd.sum().divide(nAnos).rename('CWD_clim'),
    era.select('total_precipitation_sum').sum().multiply(1000).divide(nAnos).rename('Prec_clim'),
    era.select('temperature_2m').mean().subtract(273.15).rename('Tmean_clim')
  ]);
}

function bandaInund(cfg, ano, nome, fora) {
  if (!cfg.asset) return null;
  var im = ee.Image(cfg.asset);
  var a = Math.min(Math.max(ano, 1985), 2025);
  var b = cfg.anual ? cfg.padrao.replace('{ano}', String(a)) : cfg.banda;
  return im.select([b]).rename(nome).toFloat().unmask(fora);
}

function stackV3(aoi, ano) {
  var lulc = lulcAll.select('classification_' + Math.min(ano, 2025));
  var s = stackHLSv3(aoi, ano)
    .addBands(stackPALSARv3(aoi, ano))
    .addBands(stackTerreno())
    .addBands(stackFogo(ano))
    .addBands(stackClimaClim(aoi))
    .addBands(lulc.eq(4).rename('savana'));
  var d = bandaInund(STK.INUND_DIST, ano, 'inund_dist_m', STK.INUND_DIST_FORA);
  var f = bandaInund(STK.INUND_FREQ, ano, 'inund_freq', STK.INUND_FREQ_FORA);
  if (d) s = s.addBands(d);
  if (f) s = s.addBands(f);
  if (STK.ALTURA_DOSSEL) s = s.addBands(ee.Image(STK.ALTURA_DOSSEL).select(0).rename('altura_dossel_m'));
  return s.toFloat();
}

// ════════════════════════════════════════════════════════════════════════
// TREINO
// ════════════════════════════════════════════════════════════════════════
var ifn = ee.FeatureCollection(M.TREINO_IFN);
var gedi = ee.FeatureCollection(M.TREINO_GEDI);

// covariáveis: as de M.COV, ou as colunas do treino que existem no stack
var bandasStack = stackV3(regiao, M.ANO_PREVIA).bandNames();
var COV = M.COV.length ? ee.List(M.COV)
  : bandasStack.filter(ee.Filter.inList('item', ifn.first().propertyNames()));
var FEATS = COV.add('savana').distinct();
var FEATS_C2 = FEATS.add('predB');

var ifnOk = ifn.filter(ee.Filter.notNull(FEATS.add('log_y')));
var gediOk = gedi.filter(ee.Filter.notNull(FEATS.add('log_y')));
print('Covariáveis usadas:', FEATS);
print('IFN (por classe):', ifnOk.aggregate_histogram('classe'), 'GEDI (por classe):', gediOk.aggregate_histogram('classe'));

function rf(fc, feats) {
  var p = {seed: M.SEED};
  for (var k in M.RF) p[k] = M.RF[k];
  return ee.Classifier.smileRandomForest(p).setOutputMode('REGRESSION').train(fc, 'log_y', feats);
}
function duan(nome, classe) {
  var d = M.DUAN[nome + '_' + M.MODO];
  return classe === null ? d : d[String(classe)];
}
// log1p -> Mg/ha com Duan
function volta(img, d) { return img.exp().multiply(d).subtract(1).max(0); }
function voltaNum(v, d) { return ee.Number(v).exp().multiply(d).subtract(1).max(0); }

// partes: por classe (cada classe com seu B e seu C2) ou um modelo único
var PARTES = M.MODO === 'classe'
  ? M.CLASSES.map(function (c) {
      return {classe: c, nome: c === 3 ? 'floresta' : 'savana',
              ifn: ifnOk.filter(ee.Filter.eq('classe', c)), gedi: gediOk.filter(ee.Filter.eq('classe', c))};
    })
  : [{classe: null, nome: '', ifn: ifnOk, gedi: gediOk}];

PARTES.forEach(function (p) {
  p.rfB = rf(p.gedi, FEATS);
  p.dB = duan('B', p.classe);
  // predB nas parcelas (direto na tabela)
  var ifnB = p.ifn.classify(p.rfB, 'logB').map(function (f) {
    return f.set('predB', voltaNum(f.get('logB'), p.dB));
  });
  p.rfC2 = rf(ifnB, FEATS_C2);
  p.dC2 = duan('C2', p.classe);
});

// ════════════════════════════════════════════════════════════════════════
// MAPA DE UM ANO
// ════════════════════════════════════════════════════════════════════════
function mapaAno(ano) {
  var s = stackV3(regiao, ano).updateMask(DENTRO);
  var bandas = [];
  PARTES.forEach(function (p) {
    var suf = p.nome ? '_' + p.nome : '';
    var predB = volta(s.select(FEATS).classify(p.rfB), p.dB).rename('predB');
    var c2 = volta(s.addBands(predB).select(FEATS_C2).classify(p.rfC2), p.dC2);
    bandas.push(c2.rename('agbd' + suf), predB.rename('predB' + suf));
  });
  var classe = lulcAll.select('classification_' + Math.min(ano, 2025)).rename('classe_c11');
  return {img: ee.Image.cat(bandas).toFloat(), classe: classe.updateMask(DENTRO)};
}

// ════════════════════════════════════════════════════════════════════════
// PRÉVIA E EXPORT
// ════════════════════════════════════════════════════════════════════════
var VIS = {min: 0, max: 150, palette: ['#ffffe5', '#d9f0a3', '#78c679', '#238443', '#004529']};
Map.setOptions('SATELLITE');
Map.centerObject(bap, 7);
var prev = mapaAno(M.ANO_PREVIA);
prev.img.bandNames().evaluate(function (bs) {
  (bs || []).forEach(function (b) {
    Map.addLayer(prev.img.select(b), VIS, b + ' ' + M.ANO_PREVIA + ' (Mg/ha)', b === bs[0], 0.85);
  });
});
Map.addLayer(bap.style({color: 'ffffff', fillColor: '00000000', width: 1.5}), {}, 'BAP');
print('Bandas de cada ano:', prev.img.bandNames().add('classe_c11'));

if (M.EXPORTAR) {
  M.ANOS.forEach(function (ano) {
    var r = mapaAno(ano);
    var img = r.img.multiply(M.FATOR_SAIDA).round().toUint16()
      .addBands(r.classe.toUint16())
      .set({'system:time_start': ee.Date.fromYMD(ano, 1, 1).millis(), ano: ano, fluxo: 'C2', versao: 'v3',
            modo: M.MODO, unidade: 'Mg/ha x ' + M.FATOR_SAIDA + ' (classe_c11 sem escala)',
            palsar_ano: Math.min(Math.max(ano, STK.PALSAR_ANOS[0]), STK.PALSAR_ANOS[1])});
    var nome = 'BAP_AGBD_C2_v3_' + ano;
    var comum = {image: img, description: nome, region: regiao.bounds(1), scale: M.ESCALA,
                 crs: 'EPSG:4326', maxPixels: 1e13};
    if (M.DESTINO === 'asset') {
      comum.assetId = M.COLECAO_SAIDA + '/' + nome;
      comum.pyramidingPolicy = {'.default': 'mean', 'classe_c11': 'mode'};
      Export.image.toAsset(comum);
    } else {
      comum.folder = M.PASTA_DRIVE; comum.fileNamePrefix = nome; comum.fileFormat = 'GeoTIFF';
      comum.formatOptions = {cloudOptimized: true, noData: 65535};
      comum.shardSize = 256; comum.fileDimensions = 16384;
      Export.image.toDrive(comum);
    }
  });
  print('Exports agendados:', M.ANOS.length, 'anos');
}
