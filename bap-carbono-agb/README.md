# Carbono acima do solo na Bacia do Alto Paraguai (2013–2025)

Códigos usados para produzir os mapas anuais de carbono acima do solo da BAP, em 30 m e t C/ha, em dois estratos:

- **Florestal** (floresta e savana): fluxo C2, Random Forest treinado no IFN com a previsão de um modelo GEDI como covariável.
- **Herbáceo** (campo alagado, formação campestre, pastagem e água sazonal): GPP do Global Pasture Watch com τ recalibrado por classe e regime de cheia.

A metodologia completa está em [`docs/sintese_metodologica_BAP_2013_2025.docx`](docs/sintese_metodologica_BAP_2013_2025.docx).

Equipe Pantanal: Eduardo Rosa, Julya Paes, Mariana Dias.

## Estrutura e ordem de execução

| Passo | Arquivo | Onde roda | O que faz | Saída |
| --- | --- | --- | --- | --- |
| 1 | `01_amostras/BAP_v3_amostras.js` | GEE Code Editor | Extrai as subunidades do IFN e os disparos GEDI L4A (2019–2024) com covariáveis, pureza, borda e fogo | CSVs no Drive (`BAP_v3/`) |
| 2 | `02_modelo_c2/BAP_v3_C2_anual.ipynb` | Colab | Filtra as amostras, avalia os fluxos (CV por blocos), calcula os fatores de Duan e gera as tabelas de treino | Assets `treino_IFN_v3`, `treino_GEDI_v3`; valores de `DUAN` e `COV` |
| 3 | `03_mapa_c2/BAP_v3_mapa_C2_anual.js` | GEE Code Editor | Treina os RF B e C2 no GEE e aplica ano a ano (2013–2025), floresta e savana | ImageCollection de AGB lenhosa (Mg/ha × 10) |
| 4a | `04_herbaceo/BAP_unidade_inundacao.js` | GEE Code Editor | Analisa a alternância 11/12/33 com a cheia e define a unidade de inundação | Tabelas CSV (diagnóstico) |
| 4b | `04_herbaceo/BAP_herbaceo_anual.js` | GEE Code Editor | Calibra o τ por classe × regime e "sem classe", gera o herbáceo anual e a sensibilidade | ImageCollection `BAP_AGB_HERB_V1` (× 100) |
| 4c | `04_herbaceo/BAP_herbaceo_comparacao.js` | GEE Code Editor | Compara GPP original, GPP calibrado e o modelo espectral de Fonseca (opcional) | CSV de estatísticas |
| 5 | `05_entrega/BAP_entrega_carbono.js` | GEE Code Editor | Integra os estratos (peso lenhoso w, limiar 30 Mg/ha, máscaras, preenchimento) e converte para t C/ha | `BAP_carbono_florestal_v1`, `BAP_carbono_herbaceo_v1` |
| — | `extras/BAP_visualizar_AGBD_v08_entrega.js` | GEE Code Editor | Visualizador da série, com camadas da entrega e gráfico por pixel | — |
| — | `extras/BAP_pantanal_estatisticas.js` | GEE Code Editor | Estatísticas anuais só no bioma Pantanal | CSV |

Cada script GEE é autocontido: os parâmetros ficam no objeto de configuração no topo (`C`, `M`, `H` ou `X`) e a exportação só começa com `EXPORTAR: true`.

## Antes de rodar

**Passo 3 (mapa C2):**
- Cole em `M.DUAN` e `M.COV` os valores que a célula final do notebook imprime. No repositório estão os valores neutros (1).
- `M.COLECAO_SAIDA` aponta para a coleção de teste (`BAP_AGBD_C2_v3`). A série entregue foi exportada para a coleção do C2 com a máscara corrigida (`.../PANTANAL_FOREST/BAP_AGBD_C2_V4`): ajuste para o destino que for usar e crie a ImageCollection vazia antes.

**Passo 5 (entrega):**
- `X.SERIES.C2` deve apontar para a coleção exportada no passo 3, com todos os anos de 2013 a 2025 (o script para com erro se faltar algum).
- `X.COL_HERB` deve apontar para a coleção do passo 4b.

## Produto

Dois assets, cada um uma imagem multibanda com as bandas `agb_carbon_2013` … `agb_carbon_2025`, em t C/ha, 30 m, grade do MapBiomas Coleção 11. O carbono acima do solo do pixel é a soma dos dois.

## Dependências

- Google Earth Engine com acesso aos assets do MapBiomas (Coleção 11, Fogo Coleção 5, Pantanal inundação), GEDI L4A/L2A, HLSL30, ALOS PALSAR, NASADEM, MERIT Hydro, ERA5-Land, ETH canopy height e Global Pasture Watch.
- Notebook: Python 3 com `numpy`, `pandas`, `scipy`, `scikit-learn` e `earthengine-api` (já presentes no Colab).
