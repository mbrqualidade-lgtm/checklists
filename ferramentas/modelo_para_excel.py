"""Gera uma planilha de revisão a partir de um modelo de checklist (JSON).

Uso: python -I ferramentas\\modelo_para_excel.py modelos\\bpf_opao.json saida.xlsx
"""
import json
import sys

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

GRAFITE = "3A3A3C"
DOURADO = "C9A13B"
DOURADO_CLARO = "F4EBD3"
CINZA = "F2F2F2"
COR_PESO = {1: "E8F1E4", 2: "FFF2CC", 4: "F8D7D3", 8: "E06666"}


def gerar(caminho_json, saida):
    modelo = json.load(open(caminho_json, encoding="utf-8"))
    wb = Workbook()
    ws = wb.active
    ws.title = "Checklist"
    fino = Side(style="thin", color="BFBFBF")
    borda = Border(left=fino, right=fino, top=fino, bottom=fino)
    arial = lambda **k: Font(name="Arial", **k)

    ws.merge_cells("A1:F1")
    ws["A1"] = modelo["nome"] + " — O Pão (revisão)"
    ws["A1"].font = arial(bold=True, size=14, color="FFFFFF")
    ws["A1"].fill = PatternFill("solid", fgColor=GRAFITE)
    ws["A1"].alignment = Alignment(vertical="center", indent=1)
    ws.row_dimensions[1].height = 30
    ws.merge_cells("A2:F2")
    ws["A2"] = ("Peso: 1 = leve · 2 = moderado · 4 = grave · 8 = gravíssimo. Item grave ou gravíssimo "
                "não conforme limita a classificação a Médio. Pode mudar o peso (lista), o texto, "
                "apagar ou acrescentar linhas. Use a coluna COMENTÁRIO para observações.")
    ws["A2"].font = arial(size=9, italic=True, color=GRAFITE)
    ws["A2"].fill = PatternFill("solid", fgColor=DOURADO_CLARO)

    cab = ["Nº", "Pergunta", "Peso", "Gravidade", "Ajuda (aparece no botão ?)", "Comentário"]
    for c, t in enumerate(cab, 1):
        cel = ws.cell(row=4, column=c, value=t)
        cel.font = arial(bold=True, color="FFFFFF")
        cel.fill = PatternFill("solid", fgColor=DOURADO)
        cel.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cel.border = borda

    dv = DataValidation(type="list", formula1='"1,2,4,8"', allow_blank=False)
    ws.add_data_validation(dv)
    r = 5
    total = 0
    for sec in modelo["secoes"]:
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=6)
        cel = ws.cell(row=r, column=1, value=f'{sec["n"]}. {sec["nome"].upper()}')
        cel.font = arial(bold=True, color="FFFFFF")
        cel.fill = PatternFill("solid", fgColor=GRAFITE)
        r += 1
        for it in sec["itens"]:
            vals = [it["n"], it["texto"], it["peso"], None, it.get("ajuda", ""), ""]
            for c, v in enumerate(vals, 1):
                cel = ws.cell(row=r, column=c, value=v)
                cel.font = arial(size=10)
                cel.border = borda
                cel.alignment = Alignment(vertical="top", wrap_text=True,
                                          horizontal="center" if c in (1, 3, 4) else "left")
            ws.cell(row=r, column=4).value = f'=IF(C{r}=8,"Gravíssimo",IF(C{r}=4,"Grave",IF(C{r}=2,"Moderado",IF(C{r}=1,"Leve",""))))'
            ws.cell(row=r, column=3).fill = PatternFill("solid", fgColor=COR_PESO.get(it["peso"], CINZA))
            dv.add(ws.cell(row=r, column=3))
            r += 1
            total += 1
    for col, larg in zip("ABCDEF", (7, 62, 7, 11, 48, 30)):
        ws.column_dimensions[col].width = larg
    ws.freeze_panes = "A5"
    ws.print_title_rows = "4:4"
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True

    res = wb.create_sheet("Resumo")
    res["A1"] = "Seção"; res["B1"] = "Perguntas"; res["C1"] = "Leves (1)"; res["D1"] = "Moderadas (2)"; res["E1"] = "Graves (4)"; res["F1"] = "Gravíssimos (8)"
    for c in range(1, 7):
        res.cell(row=1, column=c).font = arial(bold=True, color="FFFFFF")
        res.cell(row=1, column=c).fill = PatternFill("solid", fgColor=GRAFITE)
    for i, sec in enumerate(modelo["secoes"], 2):
        pesos = [it["peso"] for it in sec["itens"]]
        for c, v in enumerate([f'{sec["n"]}. {sec["nome"]}', len(pesos), pesos.count(1), pesos.count(2), pesos.count(4), pesos.count(8)], 1):
            res.cell(row=i, column=c, value=v).font = arial(size=10)
    res.column_dimensions["A"].width = 48
    wb.save(saida)
    return total


if __name__ == "__main__":
    print(gerar(sys.argv[1], sys.argv[2]), "perguntas")
