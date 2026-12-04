// ════════════════════════════════════════════════════════════════════════
// BAP v3 — AMOSTRAS IFN E GEDI PARA O FLUXO C2 ANUAL (2015–2025)
//
// O que muda em relação à v2:
//   · área de amostragem = BAP + buffer de 5 km (mais parcelas e disparos no entorno);
//   · IFN da base v3_1, recortado pelo buffer; cada parcela recebe as covariáveis e o
//     MapBiomas do SEU ano de coleta (campo 'ano'); classe = moda do MapBiomas no polígono;
//   · GEDI de 2019 a 2024 (todo o período da tabela L4A), covariáveis do ano de cada disparo;
//   · stack v3: HLS Landsat (HLSL30), PALSAR, terreno, MapBiomas Fogo, clima
//     (climatologia), inundação (seus assets) e altura do dossel (opcional);
//   · flags de fogo nas amostras (queimou no ano / no ano anterior) para o notebook decidir.
//   · GEDI sem os filtros duros de AGBD baixo (como o export v2).
//
// Exporta para o Drive:
//   BAP_v3_IFN_amostras.csv                 (1 tarefa)
//   BAP_v3_GEDI<ano>_<tile>.csv              (tiles de 2° × anos)
// ════════════════════════════════════════════════════════════════════════

var C = {
  ASSET_BAP: 'projects/ee-arcplan/assets/bap_pantanal_planalto',
  BUFFER_M: 5000,
  // IFN base v3_1 (a mesma da equipe MA/Pampa): tem o ano de coleta de cada UA
  ASSET_IFN: 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/IFN_dataset/ifn_subunidades_cruz_malta_v3_1',
  CAMPOS: {ua: 'ua', sub: 'subunid', agb: 'agb_Mgha', n_ind: 'n_ind', ano: 'ano', uf: 'uf'},
  // para usar o asset antigo: ASSET_IFN 'projects/ee-ipam/assets/IFN/IFN_2026_BR_PLOTS-v13' e
  // CAMPOS {ua: 'UA', sub: 'Subunidade', agb: 'AGB_Mg_ha', n_ind: 'n_ind', ano: null, uf: 'estado'}
  ANO_IFN: 2018,                   // sem campo de ano: todas as parcelas usam este ano; também é o ano da prévia
  CLASSES: [3, 4],
  // pureza e estabilidade: ano de coleta −1, o próprio e +1
  BUFFER_PUREZA_M: 30,
  PUREZA_MIN: 0.8,
  BORDA_MIN_M: 30,

  ANOS_GEDI: [2019, 2020, 2021, 2022, 2023, 2024],
  SENS_MIN: 0.95,
  AGBD_MIN: 0,                     // mantém zeros (decisão no notebook)
  SO_NOTURNO: true,
  FEIXES: [0, 1, 2, 3, 5, 6, 8, 11],
  TILE_GRAUS: 2,

  ESCALA: 30,
  EXPORTAR: false,
  EXPORTAR_IFN: true,
  EXPORTAR_GEDI: true,
  SO_TILES: [],                    // ex.: ['t01_02']
  SO_ANOS_GEDI: [],                // ex.: [2019] para testar
  MAX_GRANULES: 25,                // granules por tarefa; acima disso o tile×ano vira _p1, _p2...
  // refazer só as que falharam (nome base, sem _p): ex. ['BAP_v3_GEDI2022_t01_03']; [] = todas
  SO_TAREFAS: [],
  PASTA_DRIVE: 'BAP_v3'
};

var bap = ee.FeatureCollection(C.ASSET_BAP);
var bapGeom = bap.geometry();
var area = bapGeom.buffer(C.BUFFER_M, 100);        // BAP + 5 km
var EPOCA_GEDI = Date.UTC(2018, 0, 1);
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
  for (var a = ano - j; a <= ano + j; a++) secas.push(hlsSeca(aoi, a));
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
// BORDA E FOGO DAS AMOSTRAS
// ════════════════════════════════════════════════════════════════════════
var PROJ = lulcAll.select(0).projection().atScale(30);
function distBorda(ano) {
  var img = lulcAll.select('classification_' + ano).unmask(0);
  var borda = img.focalMax(1, 'square', 'pixels').neq(img.focalMin(1, 'square', 'pixels'))
    .reproject(PROJ).unmask(0);
  return borda.fastDistanceTransform(16).sqrt().multiply(30).add(15)
    .min(500).reproject(PROJ).rename('borda_m').toFloat();
}
var DENTRO_BAP = ee.Image().paint(bap).eq(0).unmask(0).rename('dentro_bap');   // 1 na BAP, 0 no buffer
function fogoNoAno(ano) {
  var a = Math.min(ano, STK.FOGO_ANOS[1]);
  return ee.Image(STK.FOGO).select('burned_coverage_' + a).unmask(0).gt(0);
}

// ════════════════════════════════════════════════════════════════════════
// IFN — cada parcela com as covariáveis e o MapBiomas DO SEU ANO DE COLETA
// ════════════════════════════════════════════════════════════════════════
var K = C.CAMPOS;
var ifnTodas = ee.FeatureCollection(C.ASSET_IFN).filterBounds(area);
if (K.ano) ifnTodas = ifnTodas.filter(ee.Filter.notNull([K.ano]));

// valor numérico de um dicionário; ausente ou nulo -> padrão
function getNum(d, k, padrao) {
  var v = ee.Algorithms.If(d.contains(k), d.get(k), padrao);
  return ee.Number(ee.Algorithms.If(v, v, padrao));
}
function getStr(d, k) { return ee.Algorithms.If(d.contains(k), d.get(k), ''); }

function flagsIFN(fc, ano) {
  var lulcAno = lulcAll.select('classification_' + ano);
  var anosEst = [ano - 1, ano, Math.min(ano + 1, 2025)];
  var fracBands = [];
  anosEst.forEach(function (y, i) {
    C.CLASSES.forEach(function (c) {
      fracBands.push(lulcAll.select('classification_' + y).eq(c).rename('f' + c + '_' + i));
    });
  });
  var fracImg = ee.Image.cat(fracBands).toFloat();
  var bordaImg = distBorda(ano);
  var fogoImg = fogoNoAno(ano).rename('fogo_ano_campo')
    .addBands(fogoNoAno(ano - 1).rename('fogo_ano_anterior')).addBands(DENTRO_BAP).toFloat();
  return fc.map(function (f) {
    var d = f.toDictionary();
    var geo = f.geometry();
    var moda = ee.Dictionary(lulcAno.rename('c').reduceRegion({reducer: ee.Reducer.mode(),
      geometry: geo.buffer(15), scale: C.ESCALA, tileScale: 4}));
    var cls = getNum(moda, 'c', -1).int();
    var classeOk = ee.Number(ee.List(C.CLASSES).indexOf(cls)).gte(0);
    var fr = ee.Dictionary(fracImg.reduceRegion({reducer: ee.Reducer.mean(),
      geometry: geo.buffer(C.BUFFER_PUREZA_M), scale: C.ESCALA, tileScale: 4}));
    var purezas = [0, 1, 2].map(function (i) {
      return getNum(fr, ee.String('f').cat(cls.format('%d')).cat('_' + i), 0);
    });
    var purezaMin = ee.Number(ee.List(purezas).reduce(ee.Reducer.min()));
    var bPoli = getNum(ee.Dictionary(bordaImg.reduceRegion({reducer: ee.Reducer.min(), geometry: geo,
      scale: C.ESCALA, tileScale: 4})), 'borda_m', -1);
    var bCent = getNum(ee.Dictionary(bordaImg.reduceRegion({reducer: ee.Reducer.first(),
      geometry: geo.centroid(1), scale: C.ESCALA})), 'borda_m', -1);
    var borda = ee.Number(ee.Algorithms.If(bPoli.gte(0), bPoli, bCent));
    var fg = ee.Dictionary(fogoImg.reduceRegion({reducer: ee.Reducer.max(), geometry: geo.buffer(15),
      scale: C.ESCALA, tileScale: 4}));
    var nInd = getNum(d, K.n_ind, 0);
    var agb = getNum(d, K.agb, 0);
    var zerada = nInd.eq(0).or(agb.lte(0));
    var fPureza = purezaMin.lt(C.PUREZA_MIN);
    var fBorda = borda.gte(0).and(borda.lt(C.BORDA_MIN_M));
    var pt = geo.centroid(1);
    var c = pt.coordinates();
    return ee.Feature(pt, {
      UA: getStr(d, K.ua), Subunidade: getStr(d, K.sub), estado: getStr(d, K.uf),
      AGB_Mg_ha: agb, n_ind: nInd, ano_campo: ano,
      classe: cls, pureza_min: purezaMin, pureza_anoant: purezas[0], pureza_ano: purezas[1],
      pureza_anopos: purezas[2], borda_m: borda,
      f_zerada: zerada, f_classe: classeOk.eq(0), f_pureza: fPureza, f_borda: fBorda,
      f_fogo_campo: getNum(fg, 'fogo_ano_campo', 0), f_fogo_anterior: getNum(fg, 'fogo_ano_anterior', 0),
      usar_gee: zerada.eq(0).and(classeOk).and(fPureza.eq(0)).and(fBorda.eq(0)),
      dentro_bap: getNum(fg, 'dentro_bap', 0), lon: c.get(0), lat: c.get(1)
    });
  });
}

// parcelas de um ano de coleta, com flags e o stack v3 daquele ano
function ifnDoAno(ano) {
  var fc = K.ano ? ifnTodas.filter(ee.Filter.eq(K.ano, ano)) : ifnTodas;
  return stackV3(area, ano).unmask(-9999).reduceRegions({
    collection: flagsIFN(fc, ano), reducer: ee.Reducer.first(), scale: C.ESCALA, tileScale: 8});
}

// ════════════════════════════════════════════════════════════════════════
// GEDI
// ════════════════════════════════════════════════════════════════════════
var GEDI_PROPS = ['shot_number', 'agbd', 'agbd_se', 'sensitivity', 'beam', 'pft_class',
  'landsat_treecover', 'delta_time', 'solar_elevation'];

function filtroGedi(fc, aoi) {
  fc = fc.filterBounds(aoi)
    .filter(ee.Filter.eq('l4_quality_flag', 1))
    .filter(ee.Filter.eq('degrade_flag', 0))
    .filter(ee.Filter.gte('agbd', C.AGBD_MIN))
    .filter(ee.Filter.gte('sensitivity', C.SENS_MIN))
    .filter(ee.Filter.inList('beam', C.FEIXES));
  if (C.SO_NOTURNO) fc = fc.filter(ee.Filter.lt('solar_elevation', 0));
  return fc.map(function (f) {
    var a = ee.Number(f.get('agbd'));
    return f.set('rel_erro', ee.Algorithms.If(a.gt(0), ee.Number(f.get('agbd_se')).divide(a), 99));
  });
}

function rh98DoMes(fc, ano, m) {
  var t0 = (Date.UTC(ano, m, 1) - EPOCA_GEDI) / 1000;
  var t1 = (Date.UTC(ano, m + 1, 1) - EPOCA_GEDI) / 1000;
  var l2 = ee.ImageCollection('LARSE/GEDI/GEDI02_A_002_MONTHLY')
    .filterDate(ee.Date(Date.UTC(ano, m, 1)), ee.Date(Date.UTC(ano, m + 1, 1)))
    .map(function (im) {
      return im.updateMask(im.select('quality_flag').eq(1))
               .updateMask(im.select('degrade_flag').eq(0)).select('rh98');
    });
  var img = ee.Image(ee.Algorithms.If(l2.size().gt(0), l2.mosaic(), ee.Image.constant(-9999)))
    .select([0], ['rh98']).unmask(-9999).toFloat();
  var sub = fc.filter(ee.Filter.gte('delta_time', t0)).filter(ee.Filter.lt('delta_time', t1));
  return img.reduceRegions({collection: sub, reducer: ee.Reducer.first().setOutputs(['rh98']),
                            scale: 25, tileScale: 4})
    .map(function (f) { return f.set('mes', m + 1); });
}
function addRh98(fc, ano) {
  var meses = [];
  for (var m = 0; m < 12; m++) meses.push(rh98DoMes(fc, ano, m));
  return ee.FeatureCollection(meses).flatten();
}

function estaticoGedi(ano) {
  return lulcAll.select('classification_' + ano).rename('classe').unmask(0)
    .addBands(lulcAll.select('classification_' + (ano - 1)).rename('classe_ant').unmask(0))
    .addBands(distBorda(ano))
    .addBands(fogoNoAno(ano).rename('f_fogo_ano'))
    .addBands(fogoNoAno(ano - 1).rename('f_fogo_anterior'))
    .addBands(DENTRO_BAP)
    .toFloat();
}

// Cada granule é processado separado (reduceRegions por granule) e só depois tudo é juntado:
// um reduceRegions único com milhares de disparos × 45 bandas estourava
// "Computed value is too large".
function amostrasGedi(granules, aoi, ano) {
  var estatico = estaticoGedi(ano);
  var stack = stackV3(aoi, ano).unmask(-9999);
  return ee.FeatureCollection(granules.map(function (t) {
    var fc = filtroGedi(ee.FeatureCollection(t), aoi).select(GEDI_PROPS.concat(['rel_erro']));
    return amostrasGranule(fc, ano, estatico, stack);
  })).flatten();
}

function amostrasGranule(fc, ano, estatico, stack) {
  fc = estatico.reduceRegions({collection: fc, reducer: ee.Reducer.first(),
                               scale: C.ESCALA, tileScale: 4})
    .filter(ee.Filter.inList('classe', C.CLASSES))
    .map(function (f) {
      var c = f.geometry().coordinates();
      var d = f.toDictionary();
      var borda = getNum(d, 'borda_m', 0);
      return f.set({
        ano: ano, lon: c.get(0), lat: c.get(1),
        f_borda: borda.lt(C.BORDA_MIN_M),
        f_instavel: getNum(d, 'classe', 0).neq(getNum(d, 'classe_ant', 0))
      });
    });
  fc = addRh98(fc, ano);
  return stack.reduceRegions({collection: fc, reducer: ee.Reducer.first(), scale: C.ESCALA, tileScale: 16});
}

// ════════════════════════════════════════════════════════════════════════
// PRÉVIA E CONTAGENS
// ════════════════════════════════════════════════════════════════════════
Map.centerObject(bap, 6);
Map.addLayer(ee.FeatureCollection([ee.Feature(area)]).style({color: 'ffaa00', fillColor: '00000000', width: 1}),
  {}, 'BAP + ' + C.BUFFER_M / 1000 + ' km');
Map.addLayer(bap.style({color: '333333', fillColor: '00000000', width: 1}), {}, 'BAP');
var ifnPrev = flagsIFN(K.ano ? ifnTodas.filter(ee.Filter.eq(K.ano, C.ANO_IFN)) : ifnTodas, C.ANO_IFN);
Map.addLayer(ifnPrev.filter(ee.Filter.eq('usar_gee', 1)).style({color: '00c2ff', pointSize: 4}), {}, 'IFN aceitas (' + C.ANO_IFN + ')');
Map.addLayer(ifnPrev.filter(ee.Filter.eq('usar_gee', 0)).style({color: 'ff3b30', pointSize: 4}), {}, 'IFN reprovadas (' + C.ANO_IFN + ')');
var prev = stackV3(area, C.ANO_IFN);
Map.addLayer(prev.select('NDVI_p50'), {min: 0.2, max: 0.9, palette: ['f7f4e9', '78c679', '004529']}, 'NDVI p50 ' + C.ANO_IFN, false);
Map.addLayer(prev.select('anos_desde_fogo'), {min: 0, max: 41, palette: ['b2182b', 'fdae61', 'ffffbf', 'abd9e9', '2c7bb6']},
  'Anos desde o último fogo (' + C.ANO_IFN + ')', false);
print('Bandas do stack v3:', prev.bandNames());
print('IFN no buffer:', ifnTodas.size());
if (K.ano) print('IFN no buffer por ano de coleta:', ifnTodas.aggregate_histogram(K.ano));
print('IFN ' + C.ANO_IFN + ' por motivo', ee.Dictionary({
  zerada: ifnPrev.aggregate_sum('f_zerada'), classe_fora: ifnPrev.aggregate_sum('f_classe'),
  pureza_baixa: ifnPrev.aggregate_sum('f_pureza'), borda: ifnPrev.aggregate_sum('f_borda'),
  fogo_no_ano: ifnPrev.aggregate_sum('f_fogo_campo'), aceitas: ifnPrev.aggregate_sum('usar_gee'),
  dentro_bap: ifnPrev.aggregate_sum('dentro_bap')}));

// ════════════════════════════════════════════════════════════════════════
// EXPORTS (selectors = todas as propriedades: o notebook acha as covariáveis sozinho)
// ════════════════════════════════════════════════════════════════════════
var IFN_COLS = ['UA', 'Subunidade', 'estado', 'ano_campo', 'classe', 'AGB_Mg_ha', 'n_ind',
  'pureza_min', 'pureza_anoant', 'pureza_ano', 'pureza_anopos', 'borda_m', 'f_zerada', 'f_classe',
  'f_pureza', 'f_borda', 'f_fogo_campo', 'f_fogo_anterior', 'usar_gee', 'dentro_bap', 'lon', 'lat'];
var GEDI_COLS = ['shot_number', 'ano', 'mes', 'agbd', 'agbd_se', 'rel_erro', 'rh98', 'sensitivity',
  'beam', 'pft_class', 'landsat_treecover', 'classe', 'classe_ant', 'borda_m', 'f_borda',
  'f_instavel', 'f_fogo_ano', 'f_fogo_anterior', 'dentro_bap', 'lon', 'lat'];

function pad2(n) { return ('0' + n).slice(-2); }

prev.bandNames().evaluate(function (COV_COLS) {
  if (!C.EXPORTAR) return;
  if (C.EXPORTAR_IFN) {
    // um único CSV, juntando os anos de coleta (cada ano com o seu stack)
    var anosIFN = K.ano ? ifnTodas.aggregate_array(K.ano).distinct().sort() : ee.List([C.ANO_IFN]);
    anosIFN.evaluate(function (anos) {
      print('IFN: anos de coleta no buffer', anos);
      var fora = anos.filter(function (a) { return a < 2013 || a > 2025; });
      if (fora.length) print('IFN: anos fora de 2013–2025 ficam de fora (sem HLS L30):', fora);
      var fcs = anos.filter(function (a) { return a >= 2013 && a <= 2025; })
        .map(function (a) { return ifnDoAno(a); });
      Export.table.toDrive({collection: ee.FeatureCollection(fcs).flatten(), description: 'BAP_v3_IFN_amostras',
        folder: C.PASTA_DRIVE, fileFormat: 'CSV', selectors: IFN_COLS.concat(COV_COLS)});
    });
  }
  if (!C.EXPORTAR_GEDI) return;
  var anos = C.SO_ANOS_GEDI.length ? C.SO_ANOS_GEDI : C.ANOS_GEDI;
  area.bounds(1).coordinates().get(0).evaluate(function (ring) {
    var xs = ring.map(function (p) { return p[0]; });
    var ys = ring.map(function (p) { return p[1]; });
    var x0 = Math.floor(Math.min.apply(null, xs)), x1 = Math.ceil(Math.max.apply(null, xs));
    var y0 = Math.floor(Math.min.apply(null, ys)), y1 = Math.ceil(Math.max.apply(null, ys));
    var T = C.TILE_GRAUS, tiles = [];
    for (var i = 0, x = x0; x < x1; x += T, i++) {
      for (var j = 0, y = y0; y < y1; y += T, j++) {
        tiles.push({id: 't' + pad2(i) + '_' + pad2(j), bbox: [x, y, x + T, y + T]});
      }
    }
    if (C.SO_TILES.length) tiles = tiles.filter(function (t) { return C.SO_TILES.indexOf(t.id) >= 0; });
    tiles.forEach(function (t) {
      var aoi = ee.Geometry.BBox(t.bbox[0], t.bbox[1], t.bbox[2], t.bbox[3]).intersection(area, 100);
      anos.forEach(function (ano) {
        ee.FeatureCollection('LARSE/GEDI/GEDI04_A_002_INDEX')
          .filter(ee.Filter.gte('time_start', ano + '-01-01T00:00:00Z'))
          .filter(ee.Filter.lt('time_start', (ano + 1) + '-01-01T00:00:00Z'))
          .filterBounds(aoi).aggregate_array('table_id').distinct()
          .evaluate(function (gr) {
            if (!gr || gr.length === 0) { print(t.id, ano, 'sem granules'); return; }
            var base = 'BAP_v3_GEDI' + ano + '_' + t.id;
            if (C.SO_TAREFAS.length && C.SO_TAREFAS.indexOf(base) < 0) return;
            // divide em partes de até MAX_GRANULES granules (uma tarefa e um CSV por parte)
            var partes = Math.ceil(gr.length / C.MAX_GRANULES);
            print(base, gr.length + ' granules', '->', partes + ' tarefa(s)');
            for (var k = 0; k < partes; k++) {
              var sub = gr.slice(k * C.MAX_GRANULES, (k + 1) * C.MAX_GRANULES);
              Export.table.toDrive({collection: amostrasGedi(sub, aoi, ano),
                description: partes > 1 ? base + '_p' + (k + 1) : base, folder: C.PASTA_DRIVE,
                fileFormat: 'CSV', selectors: GEDI_COLS.concat(COV_COLS)});
            }
          });
      });
    });
  });
});
