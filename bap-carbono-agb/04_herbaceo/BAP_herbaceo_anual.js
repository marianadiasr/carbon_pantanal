// ════════════════════════════════════════════════════════════════════════
// BAP — BIOMASSA E CARBONO HERBÁCEO ANUAL (2013–2025), CALIBRADO NA REGIÃO
//
// Base: a regra do MapBiomas Pastagem/LAPIG (estoque em pé = GPP × fator da classe × τ/365),
// com o τ (dias de produção em pé) recalibrado para a BAP por ESTRATO = classe × regime de cheia,
// de modo que a MEDIANA do estoque em cada estrato bata com a biomassa herbácea medida em campo
// na região (literatura; ver ALVO abaixo). O GPP continua dando a variação no espaço e no tempo;
// a literatura dá o nível.
//
// Classes: 11 campo alagado/área pantanosa, 12 formação campestre, 15 pastagem (C11 do ano).
// Regime de cheia (frequência acumulada de inundação da Mariana): 0 = nunca/fora da cobertura,
//   1 = cheia sazonal (freq ≤ limiar), 2 = cheia longa (freq > limiar). O limiar sai da mediana
//   da frequência (>0) no campo alagado, ou do valor em H.FREQ_LIMIAR.
//
// Saída por ano (ImageCollection), Mg/ha × 100:
//   agb_herb, c_herb            por CLASSE do C11 do ano (só 11/12/15; fora delas, vazio)
//   agb_herb_area, c_herb_area  ÁREA TODA da BAP, sem máscara de classe: τ calibrado só pelo regime
//                               de cheia (a área da classe 11 muda de ano para ano; aqui a cheia é que
//                               define o estrato). Fora de campo/pastagem é extrapolação: mascare depois.
//   estrato (classe×10 + regime), regime, classe_c11.
// Regime de cheia ANUAL (REGIME_ANUAL): a frequência acumulada diz onde costuma alagar; a distância
//   horizontal do ano diz se alagou naquele ano. Cheia longa = frequência alta E alagado no ano.
//
// Diagnóstico (console): mediana do GPP×fator e τ calibrado por estrato; e o estoque mediano
// por faixa de frequência e de distância de inundação, para ver se a cheia separa algo que o
// GPP sozinho não separa.
// ════════════════════════════════════════════════════════════════════════

var H = {
  ASSET_BAP: 'projects/ee-arcplan/assets/bap_pantanal_planalto',
  C11: 'projects/mapbiomas-public/assets/brazil/lulc/collection11/mapbiomas_brazil_collection11_coverage_v3',
  GPP: 'projects/global-pasture-watch/assets/ggpp-30m/v1-1/ugpp_m',   // × 0,01, como no script MapBiomas
  FATOR_CLASSE: {11: 0.91, 15: 0.50, 12: 0.86},                       // mantidos do MapBiomas (τ absorve o resto)
  FRACAO_C: 0.47,

  // ---- biomassa aérea herbácea em pé (Mg/ha de matéria seca, inclui massa morta em pé), média anual
  // índice = regime de cheia [0 nunca, 1 sazonal, 2 longa]
  ALVO_MS: {
    // campo alagado: sazonal ≈ 3,4 (pastagem nativa inundável pastejada, norte do Pantanal:
    //   Pozer & Nogueira 2004, média 343,9 g/m²); longa ≈ 1,1 (área inundável com Hymenachne,
    //   Nhecolândia: 0,52–1,70 Mg/ha, Crispim et al. 2017)
    11: [3.4, 3.4, 1.1],
    // campestre: ≈ 3,5 (pastagem nativa em solo arenoso da Nhecolândia, Embrapa Pantanal;
    //   2,3–5,2 Mg/ha em 2014–15, Crispim et al.)
    12: [3.5, 3.5, 3.5],
    // pastagem cultivada: ≈ 2,9 (Urochloa: 1,8–4,6 Mg/ha no Pantanal, Crispim et al.; 2,8 Mg/ha de média
    //   no Cerrado de GO, Barioni & Ferreira 2007)
    15: [2.9, 2.9, 2.9]
  },
  ALVO_CAMPESTRE_PLANALTO: null,   // ex.: 5.5 (campo limpo de Brasília, Castro & Kauffman 1998) para o regime 0

  INUND_FREQ: {asset: 'projects/mapbiomas-brazil/assets/LAND-COVER/COLLECTION-11/GENERAL/SAMPLES/PANTANAL/mensal/Pant_freq_acumulada_1985_2025', banda: 0},
  INUND_DIST: {asset: 'projects/mapbiomas-brazil/assets/LAND-COVER/COLLECTION-11/GENERAL/SAMPLES/PANTANAL/mensal/Pant_dist_horizontal_inundado_1985_2025', padrao: 'dist_{ano}'},
  FREQ_LIMIAR: null,               // null = mediana da frequência > 0 no campo alagado (calculada)
  DIST_FORA: 50000,
  REGIME_ANUAL: true,              // usa a distância de inundação do ano para dizer se alagou no ano
  DIST_INUNDADO_M: 0,              // distância ≤ isto = pixel alagado no ano (confira o valor dentro da mancha)

  // ---- área toda (sem máscara de classe): alvo por regime, calibrado nos campos naturais
  AREA_TODA: true,
  ALVO_REGIME_MS: [3.4, 3.4, 1.1], // Mg/ha, [nunca, sazonal, longa]: mesmos alvos do campo alagado/campestre
  CAL_REGIME_CLASSES: [11, 12],    // classes usadas para calibrar o τ por regime (pastagem fica fora)

  // ---- unidade de inundação (BAP_unidade_inundacao.js): pixels que alternam 11/12/33 com a cheia
  // Nela o herbáceo vem da banda da área toda (regime de cheia do ano), não da classe do C11 do ano.
  // A classe 7 ficou fora: troca sobretudo com classes de fora do conjunto, não com 11/12/33.
  UNIDADE: true,
  UNIDADE_CLASSES: [11, 12, 33],
  UNIDADE_ANOS: [2013, 2025],
  UNIDADE_MIN_FRAC: 0.8,           // fração dos anos no conjunto
  UNIDADE_SO_ALAGAVEL: true,       // exige frequência de inundação > 0

  CAL_ANOS: [2013, 2016],          // anos do GPP usados na calibração (perto da maior parte das medidas)
  CAL_CLASSE_ANO: 2015,            // C11 usado para definir os estratos na calibração
  ESCALA_CAL: 250,

  ANOS: [2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025],
  FATOR_SAIDA: 100,
  EXPORTAR: false,
  COLECAO_SAIDA: 'projects/mapbiomas-brazil/assets/CARBON/MAPPING/COLLECTION_00/PANTANAL_GRASSLAND/BAP_AGB_HERB_V1',
  ANO_PREVIA: 2018,

  // ---- sensibilidade ao alvo da cheia longa (o elo mais fraco: um estudo só)
  // Para cada valor, recalibra (campo alagado de cheia longa e regime 2 da área toda) e exporta o
  // estoque total por ano, zona (unidade de inundação / fora) e regime: CSV herb_sensibilidade.
  SENSIB: true,
  SENSIB_ALVOS_LONGA: [1.1, 2.25, 3.4],   // Mg/ha: Hymenachne · intermediário · sem efeito da cheia
  SENSIB_ESCALA: 250,              // 250 m basta para totais da BAP; 100 m é bem mais lento
  SENSIB_ANOS: [2014, 2018, 2020, 2024],   // 2 anos de cheia grande e 2 secos (unid_anual); [] = todos
  SENSIB_TAREFA_POR_ANO: true,     // uma tarefa por cenário × ano: rodam em paralelo
  PASTA_DRIVE: 'BAP_herbaceo'
};

var bap = ee.FeatureCollection(H.ASSET_BAP);
var regiao = bap.union(1).geometry();
var DENTRO = ee.Image(0).paint(bap, 1).eq(1).selfMask();
var c11All = ee.Image(H.C11);
var gppCol = ee.ImageCollection(H.GPP);
var anosGpp = gppCol.aggregate_array('system:index').map(function (s) { return ee.Number.parse(s); }).sort().getInfo();
print('Anos do GPP disponíveis:', anosGpp);

function anoGpp(ano) {   // ano mais próximo disponível
  return anosGpp.reduce(function (m, a) { return Math.abs(a - ano) < Math.abs(m - ano) ? a : m; }, anosGpp[0]);
}
function gppAno(ano) {
  var g = ee.Image(gppCol.filter(ee.Filter.eq('system:index', String(anoGpp(ano)))).first()).select(0);
  return g.updateMask(g.gte(0)).multiply(0.01);   // valores negativos (−65535 = sem dado) fora
}
function classe(ano) { return c11All.select('classification_' + Math.min(ano, 2025)); }
function fatorClasse(c) {
  var f = ee.Image(0);
  Object.keys(H.FATOR_CLASSE).forEach(function (k) { f = f.where(c.eq(parseInt(k, 10)), H.FATOR_CLASSE[k]); });
  return f.updateMask(f.gt(0));
}

var freq = ee.Image(H.INUND_FREQ.asset).select([H.INUND_FREQ.banda]).toFloat().unmask(0).rename('freq');
function distAno(ano) {
  var a = Math.min(Math.max(ano, 1985), 2025);
  return ee.Image(H.INUND_DIST.asset).select([H.INUND_DIST.padrao.replace('{ano}', String(a))])
    .toFloat().unmask(H.DIST_FORA).rename('dist');
}

// limiar de cheia longa
var limiar = H.FREQ_LIMIAR !== null ? ee.Number(H.FREQ_LIMIAR) :
  ee.Number(freq.updateMask(freq.gt(0).and(classe(H.CAL_CLASSE_ANO).eq(11))).updateMask(DENTRO)
    .reduceRegion({reducer: ee.Reducer.median(), geometry: regiao, scale: H.ESCALA_CAL, maxPixels: 1e13, tileScale: 4})
    .get('freq'));
print('Frequência de inundação: limiar sazonal/longa =', limiar);
var regime = ee.Image(0).where(freq.gt(0), 1).where(freq.gt(limiar), 2).rename('regime');   // fixo (1985–2025)
function regimeAno(ano) {
  if (!H.REGIME_ANUAL) return regime;
  var alagado = distAno(ano).lte(H.DIST_INUNDADO_M);
  // 2 só se costuma alagar muito E alagou no ano; alagou no ano sem histórico -> 1
  return ee.Image(0).where(freq.gt(0).or(alagado), 1).where(freq.gt(limiar).and(alagado), 2).rename('regime');
}
function estrato(ano) {
  var c = classe(ano);
  var ok = c.eq(11).or(c.eq(12)).or(c.eq(15));
  return c.multiply(10).add(regimeAno(ano)).updateMask(ok).rename('estrato');
}

// ---- alvos em Mg C/ha por estrato
var ALVO_C = {};
Object.keys(H.ALVO_MS).forEach(function (k) {
  H.ALVO_MS[k].forEach(function (v, r) {
    var ms = (k === '12' && r === 0 && H.ALVO_CAMPESTRE_PLANALTO) ? H.ALVO_CAMPESTRE_PLANALTO : v;
    ALVO_C[String(parseInt(k, 10) * 10 + r)] = ms * H.FRACAO_C;
  });
});

// ════════════════════════════════════════════════════════════════════════
// CALIBRAÇÃO: τ (dias) por estrato = alvo / mediana(GPP × fator) × 365
// ════════════════════════════════════════════════════════════════════════
var anosCal = []; for (var a = H.CAL_ANOS[0]; a <= H.CAL_ANOS[1]; a++) anosCal.push(a);
var cCal = classe(H.CAL_CLASSE_ANO);
var gppfCal = ee.ImageCollection(anosCal.map(function (a) { return gppAno(a); })).mean()
  .multiply(fatorClasse(cCal)).rename('gppf');
var grupos = ee.List(gppfCal.addBands(estrato(H.CAL_CLASSE_ANO)).updateMask(DENTRO).reduceRegion({
  reducer: ee.Reducer.median().combine(ee.Reducer.count(), null, true).group({groupField: 1, groupName: 'estrato'}),
  geometry: regiao, scale: H.ESCALA_CAL, maxPixels: 1e13, tileScale: 4}).get('groups'));
var alvoDict = ee.Dictionary(ALVO_C);
var cal = ee.FeatureCollection(grupos.map(function (g) {
  g = ee.Dictionary(g);
  var e = ee.Number(g.get('estrato')).int();
  var alvo = ee.Number(alvoDict.get(e.format('%d'), -1));
  var med = ee.Number(g.get('median'));
  var k = ee.Number(ee.Algorithms.If(alvo.gt(0).and(med.gt(0)), alvo.divide(med), 0));
  return ee.Feature(null, {estrato: e, pixels_250m: g.get('count'), mediana_gppf: med,
                           alvo_tC_ha: alvo, k: k, tau_dias: k.multiply(365)});
})).filter(ee.Filter.gt('k', 0));
print('Calibração por estrato (classe×10 + regime; τ original = 30 dias):', cal);

var KEYS = cal.aggregate_array('estrato'), KS = cal.aggregate_array('k');
// estrato sem calibração (poucos pixels) usa o τ da mesma classe no regime 1, depois o original (30 d)
function kImg(est) {
  var k = est.remap(KEYS, KS, -1).rename('k');
  var cl = est.divide(10).floor();
  var k1 = cl.multiply(10).add(1).remap(KEYS, KS, -1);
  return k.where(k.lt(0), k1).where(k.lt(0).and(k1.lt(0)), 30 / 365);
}

// ---- área toda: τ por regime = alvo do regime / mediana do GPP (sem fator de classe) nos campos naturais
var gppCal = ee.ImageCollection(anosCal.map(function (a) { return gppAno(a); })).mean().rename('gpp');
var mascCalReg = ee.Image(0);
H.CAL_REGIME_CLASSES.forEach(function (k) { mascCalReg = mascCalReg.or(cCal.eq(k)); });
var gruposReg = ee.List(gppCal.addBands(regimeAno(H.CAL_CLASSE_ANO)).updateMask(mascCalReg).updateMask(DENTRO)
  .reduceRegion({reducer: ee.Reducer.median().combine(ee.Reducer.count(), null, true).group({groupField: 1, groupName: 'regime'}),
                 geometry: regiao, scale: H.ESCALA_CAL, maxPixels: 1e13, tileScale: 4}).get('groups'));
var alvoReg = ee.List(H.ALVO_REGIME_MS);
var calReg = ee.FeatureCollection(gruposReg.map(function (g) {
  g = ee.Dictionary(g);
  var r = ee.Number(g.get('regime')).int(), med = ee.Number(g.get('median'));
  var alvoC = ee.Number(alvoReg.get(r)).multiply(H.FRACAO_C);
  var k = ee.Number(ee.Algorithms.If(med.gt(0), alvoC.divide(med), 0));
  return ee.Feature(null, {regime: r, pixels_250m: g.get('count'), mediana_gpp: med, alvo_MgC_ha: alvoC,
                           k: k, tau_dias_sem_fator: k.multiply(365)});
})).filter(ee.Filter.gt('k', 0));
print('Calibração da área toda por regime (0 nunca, 1 sazonal, 2 longa):', calReg);
var KR = calReg.aggregate_array('regime'), KRS = calReg.aggregate_array('k');
function kRegImg(reg) {
  var k = reg.remap(KR, KRS, -1);
  var k1 = ee.Image(1).remap(KR, KRS, -1);              // regime sem pixels: usa o do regime 1
  return k.where(k.lt(0), k1);
}

// ---- máscara da unidade de inundação (fixa no período)
var nUnid = ee.Image(0), nAnosU = 0;
for (var au = H.UNIDADE_ANOS[0]; au <= H.UNIDADE_ANOS[1]; au++) {
  var cu = classe(au), mu = ee.Image(0);
  H.UNIDADE_CLASSES.forEach(function (k) { mu = mu.or(cu.eq(k)); });
  nUnid = nUnid.add(mu); nAnosU++;
}
var UNID = nUnid.gte(Math.ceil(H.UNIDADE_MIN_FRAC * nAnosU));
if (H.UNIDADE_SO_ALAGAVEL) UNID = UNID.and(freq.gt(0));
UNID = UNID.rename('unidade');

// ════════════════════════════════════════════════════════════════════════
// SÉRIE ANUAL
// ════════════════════════════════════════════════════════════════════════
function herbAno(ano) {
  var c = classe(ano), est = estrato(ano), reg = regimeAno(ano), gpp = gppAno(ano);
  var cHerb = gpp.multiply(fatorClasse(c)).multiply(kImg(est)).updateMask(est.mask()).rename('c_herb');
  var bandas = [cHerb.divide(H.FRACAO_C).rename('agb_herb'), cHerb];
  if (H.AREA_TODA) {
    var cArea = gpp.multiply(kRegImg(reg)).rename('c_herb_area');
    bandas.push(cArea.divide(H.FRACAO_C).rename('agb_herb_area'), cArea);
    if (H.UNIDADE) {
      // final: na unidade de inundação, área toda (cheia do ano); fora dela, por classe do C11 (11/12/15)
      var cFinal = ee.ImageCollection([cHerb.rename('c').toFloat(), cArea.updateMask(UNID).rename('c').toFloat()]).mosaic().rename('c_herb_final');
      bandas.push(cFinal.divide(H.FRACAO_C).rename('agb_herb_final'), cFinal, UNID.toFloat());
    }
  }
  bandas.push(est.toFloat(), reg.toFloat(), c.rename('classe_c11').toFloat());
  return ee.Image.cat(bandas).updateMask(DENTRO)
    .set({ano: ano, gpp_ano: anoGpp(ano), 'system:time_start': ee.Date.fromYMD(ano, 1, 1).millis()});
}

// ---- a área da classe 11 muda com a cheia? área por ano: classe 11 × regime 2 (cheia longa no ano)
var areaAnos = ee.FeatureCollection(H.ANOS.map(function (ano) {
  var a = ee.Image.pixelArea().divide(1e6);
  var im = ee.Image.cat([a.updateMask(classe(ano).eq(11)).rename('km2_classe11'),
                         a.updateMask(regimeAno(ano).eq(2)).rename('km2_cheia_longa'),
                         a.updateMask(regimeAno(ano).gte(1)).rename('km2_alagavel')]).updateMask(DENTRO);
  return ee.Feature(null, im.reduceRegion({reducer: ee.Reducer.sum(), geometry: regiao, scale: H.ESCALA_CAL,
                                           maxPixels: 1e13, tileScale: 4})).set('ano', ano);
}));
print(ui.Chart.feature.byFeature(areaAnos, 'ano', ['km2_classe11', 'km2_cheia_longa', 'km2_alagavel'])
  .setOptions({title: 'Área por ano na BAP (km²): classe 11 do C11 × regime de cheia', lineWidth: 2, pointSize: 3,
               hAxis: {format: '####'}, legend: {position: 'bottom'}}));

// ════════════════════════════════════════════════════════════════════════
// DIAGNÓSTICO: a cheia separa o estoque além do GPP?
// ════════════════════════════════════════════════════════════════════════
var hPrev = herbAno(H.ANO_PREVIA);
function faixas(img, banda, limites, nome) {
  var faixa = ee.Image(0);
  limites.forEach(function (l, i) { faixa = faixa.where(img.select(banda).gt(l), i + 1); });
  var cl = hPrev.select('classe_c11');
  [11, 12, 15].forEach(function (k) {
    var g = ee.List(hPrev.select('agb_herb').addBands(faixa.rename('faixa')).updateMask(cl.eq(k))
      .reduceRegion({reducer: ee.Reducer.median().combine(ee.Reducer.count(), null, true).group({groupField: 1, groupName: 'faixa'}),
                     geometry: regiao, scale: H.ESCALA_CAL, maxPixels: 1e13, tileScale: 4}).get('groups'));
    var fc = ee.FeatureCollection(g.map(function (d) {
      d = ee.Dictionary(d);
      var i = ee.Number(d.get('faixa')).int();
      return ee.Feature(null, {faixa: ee.List(['≤' + limites[0]].concat(limites.map(function (l) { return '>' + l; }))).get(i),
                               mediana_t_MS_ha: d.get('median'), pixels: d.get('count')});
    }));
    print(ui.Chart.feature.byFeature(fc, 'faixa', ['mediana_t_MS_ha']).setChartType('ColumnChart')
      .setOptions({title: 'Classe ' + k + ' · AGB herbácea mediana por ' + nome + ' (' + H.ANO_PREVIA + ')',
                   legend: {position: 'none'}, vAxis: {title: 'Mg/ha', viewWindow: {min: 0}}}));
  });
}
faixas(freq.addBands(distAno(H.ANO_PREVIA)), 'freq', [0, 5, 10, 20, 40, 80], 'frequência de inundação');
faixas(freq.addBands(distAno(H.ANO_PREVIA)), 'dist', [0, 250, 1000, 3000, 10000, 30000], 'distância horizontal (m)');
print('Faixas de frequência: confira a unidade do asset (meses? % do tempo?) e ajuste os limites.');

// ════════════════════════════════════════════════════════════════════════
// SENSIBILIDADE: estoque total por cenário do alvo da cheia longa
// (as medianas do GPP não dependem do alvo: só o k muda)
// ════════════════════════════════════════════════════════════════════════
function cenario(alvoLonga) {
  var alvoS = alvoDict.set('112', alvoLonga * H.FRACAO_C);
  var keys = grupos.map(function (g) { return ee.Number(ee.Dictionary(g).get('estrato')).int(); });
  var ks = grupos.map(function (g) {
    g = ee.Dictionary(g);
    var a = ee.Number(alvoS.get(ee.Number(g.get('estrato')).int().format('%d'), -1)), m = ee.Number(g.get('median'));
    return ee.Algorithms.If(a.gt(0).and(m.gt(0)), a.divide(m), 30 / 365);
  });
  var alvoR = ee.List(H.ALVO_REGIME_MS).set(2, alvoLonga);
  var kr = gruposReg.map(function (g) { return ee.Number(ee.Dictionary(g).get('regime')).int(); });
  var krs = gruposReg.map(function (g) {
    g = ee.Dictionary(g);
    return ee.Number(alvoR.get(ee.Number(g.get('regime')).int())).multiply(H.FRACAO_C).divide(g.get('median'));
  });
  return {keys: keys, ks: ks, kr: kr, krs: krs};
}
function finalCenario(ano, cen) {
  var c = classe(ano), est = estrato(ano), reg = regimeAno(ano), gpp = gppAno(ano);
  var k = est.remap(cen.keys, cen.ks, -1);
  var k1 = est.divide(10).floor().multiply(10).add(1).remap(cen.keys, cen.ks, -1);
  k = k.where(k.lt(0), k1).where(k.lt(0).and(k1.lt(0)), 30 / 365);
  var kRg = reg.remap(cen.kr, cen.krs, -1);
  kRg = kRg.where(kRg.lt(0), ee.Image(1).remap(cen.kr, cen.krs, -1));
  var cH = gpp.multiply(fatorClasse(c)).multiply(k).updateMask(est.mask()).toFloat();
  var cA = gpp.multiply(kRg).updateMask(UNID).toFloat();
  return {c: ee.ImageCollection([cH.rename('c'), cA.rename('c')]).mosaic().rename('c').updateMask(DENTRO), reg: reg};
}
if (H.SENSIB && H.AREA_TODA && H.UNIDADE) {
  var anosS = H.SENSIB_ANOS.length ? H.SENSIB_ANOS : H.ANOS;
  function linhasDe(al, anosL) {
    var cen = cenario(al);
    return ee.FeatureCollection(anosL.map(function (ano) {
      var f = finalCenario(ano, cen);
      var ha = ee.Image.pixelArea().divide(1e4);
      var grupo = UNID.multiply(10).add(f.reg).rename('grupo');
      var img = ee.Image.cat([ha.updateMask(f.c.mask()).rename('ha'), f.c.multiply(ha).rename('MgC')]).addBands(grupo);
      var g = ee.List(img.reduceRegion({reducer: ee.Reducer.sum().repeat(2).group({groupField: 2, groupName: 'grupo'}),
        geometry: regiao, scale: H.SENSIB_ESCALA, maxPixels: 1e13, tileScale: 8}).get('groups'));
      return ee.FeatureCollection(g.map(function (d) {
        d = ee.Dictionary(d);
        var s = ee.List(d.get('sum')), gr = ee.Number(d.get('grupo')).int();
        var haT = ee.Number(s.get(0)), mgc = ee.Number(s.get(1));
        return ee.Feature(null, {alvo_longa_Mg_ha: al, ano: ano,
          zona: ee.Algorithms.If(gr.divide(10).floor().eq(1), 'unidade_inundacao', 'fora_unidade'),
          regime: gr.mod(10), area_km2: haT.divide(100), C_total_MgC: mgc, AGB_total_Mg: mgc.divide(H.FRACAO_C),
          AGB_media_Mg_ha: ee.Algorithms.If(haT.gt(0), mgc.divide(H.FRACAO_C).divide(haT), 0)});
      }));
    })).flatten();
  }
  var nT = 0;
  H.SENSIB_ALVOS_LONGA.forEach(function (al) {
    var grupos_ = H.SENSIB_TAREFA_POR_ANO ? anosS.map(function (a) { return [a]; }) : [anosS];
    grupos_.forEach(function (anosL) {
      var nome = 'herb_sens_' + String(al).replace('.', 'p') + (H.SENSIB_TAREFA_POR_ANO ? '_' + anosL[0] : '');
      Export.table.toDrive({collection: linhasDe(al, anosL), description: nome, folder: H.PASTA_DRIVE,
                            fileNamePrefix: nome, fileFormat: 'CSV'});
      nT++;
    });
  });
  print('Sensibilidade: ' + nT + ' tarefas herb_sens_* (' + H.SENSIB_ALVOS_LONGA.length + ' cenários × ' + anosS.length +
        ' anos, ' + H.SENSIB_ESCALA + ' m). Dispare todas na aba Tasks: rodam em paralelo.');
}

// ════════════════════════════════════════════════════════════════════════
// PRÉVIA E EXPORT
// ════════════════════════════════════════════════════════════════════════
Map.setOptions('SATELLITE');
Map.centerObject(bap, 7);
Map.addLayer(hPrev.select('agb_herb'), {min: 0, max: 6, palette: ['#f7fcb9', '#addd8e', '#41ab5d', '#006837']},
  'AGB herbácea ' + H.ANO_PREVIA + ' (Mg/ha)');
if (H.AREA_TODA && H.UNIDADE) {
  Map.addLayer(hPrev.select('agb_herb_final'), {min: 0, max: 6, palette: ['#f7fcb9', '#addd8e', '#41ab5d', '#006837']},
    'AGB herbácea FINAL ' + H.ANO_PREVIA + ' (unidade de inundação + classes; Mg/ha)', true);
  Map.addLayer(UNID.selfMask().updateMask(DENTRO), {palette: ['#2166ac']}, 'Unidade de inundação (11/12/33)', false);
}
if (H.AREA_TODA) Map.addLayer(hPrev.select('agb_herb_area'), {min: 0, max: 6, palette: ['#f7fcb9', '#addd8e', '#41ab5d', '#006837']},
  'AGB herbácea · área toda ' + H.ANO_PREVIA + ' (Mg/ha, sem máscara de classe)', false);
Map.addLayer(regimeAno(H.ANO_PREVIA).updateMask(DENTRO), {min: 0, max: 2, palette: ['#fee08b', '#74add1', '#313695']},
  'Regime de cheia ' + H.ANO_PREVIA + ' (0 nunca, 1 sazonal, 2 longa)', false);
Map.addLayer(bap.style({color: 'ffffff', fillColor: '00000000', width: 1.5}), {}, 'BAP');

if (H.EXPORTAR) {
  H.ANOS.forEach(function (ano) {
    var h = herbAno(ano);
    var bs = H.AREA_TODA ? ['agb_herb', 'c_herb', 'agb_herb_area', 'c_herb_area'] : ['agb_herb', 'c_herb'];
    if (H.AREA_TODA && H.UNIDADE) bs = bs.concat(['agb_herb_final', 'c_herb_final']);
    var img = h.select(bs).multiply(H.FATOR_SAIDA).round().toUint16()
      .addBands(h.select(H.AREA_TODA && H.UNIDADE ? ['estrato', 'regime', 'classe_c11', 'unidade'] : ['estrato', 'regime', 'classe_c11']).toUint16())
      .set({ano: ano, gpp_ano: anoGpp(ano), versao: 'v1', unidade: 'Mg/ha x ' + H.FATOR_SAIDA,
            'system:time_start': ee.Date.fromYMD(ano, 1, 1).millis()});
    var nome = 'BAP_AGB_HERB_v1_' + ano;
    Export.image.toAsset({image: img, description: nome, assetId: H.COLECAO_SAIDA + '/' + nome,
      region: regiao.bounds(1), scale: 30, crs: 'EPSG:4326', maxPixels: 1e13,
      pyramidingPolicy: {'.default': 'mean', 'estrato': 'mode', 'regime': 'mode', 'classe_c11': 'mode'}});
  });
  print('Exports agendados:', H.ANOS.length);
}
