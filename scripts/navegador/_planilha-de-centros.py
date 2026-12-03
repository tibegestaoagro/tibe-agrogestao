# Gera as duas planilhas FICTICIAS do roteiro emporio-centros-e-titulos.py. Roda no python do SISTEMA (openpyxl), por
# subprocess, porque o python do browser-harness nao o tem. Uso: python _planilha-de-centros.py <pasta>
#
# "centros-ct.xlsx": uma aba "Leia-me" na frente (a leitura tem de pular para a aba certa), depois "Cadastro", com um
# titulo e uma linha em branco acima do cabecalho. Um caso de cada traducao da C66, e o nome de um no de sistema (C68):
#
#   01      Pessoal CT              (raiz da planilha, grupo)
#   01.01   Salarios CT             Fixa, Operacional, Recorrente, Com desembolso
#   01.02   Comissoes CT            Variavel, Operacional, Nao recorrente, Sem desembolso
#   01.03   Provisao CT             A validar, (natureza vazia), (recorrencia vazia), A validar
#   02      Impostos CT             grupo
#   02.01   IRPJ CT                 Fixo, Tributaria sobre resultado, Recorrente, Com desembolso
#   04      Operacao CT             grupo (raiz)
#   04.01   Logistica CT            grupo, dentro de 04
#   04.01.01 Fretes e carretos CT   codigo do no de sistema "frete": a importacao o REPOSICIONA, nao cria
#
# As colunas "Situacao" e "Observacao" vem preenchidas e tem de ser ignoradas (Q421).
#
# "centros-ct-defeito.xlsx": a mesma coisa, com UMA linha de pai inexistente (99.99) e um Comportamento fora da lista.
import os
import sys

from openpyxl import Workbook

CABECALHO = ["Código", "Código pai", "Nível", "Descrição", "Aceita despesa", "Comportamento", "Natureza", "Recorrência", "Efeito financeiro", "Situação", "Observação"]

LINHAS = [
    ["01", None, 1, "Pessoal CT", "Não", None, None, None, None, "Ativo", "grupo"],
    ["01.01", "01", 2, "Salários CT", "Sim", "Fixa", "Operacional", "Recorrente", "Com desembolso", "Ativo", "observacao que some"],
    ["01.02", "01", 2, "Comissões CT", "Sim", "Variável", "Operacional", "Não recorrente", "Sem desembolso", "Ativo", None],
    ["01.03", "01", 2, "Provisão CT", "Sim", "A validar", None, None, "A validar", "A validar", None],
    ["02", None, 1, "Impostos CT", "Não", None, None, None, None, "Ativo", None],
    ["02.01", "02", 2, "IRPJ CT", "Sim", "Fixo", "Tributária sobre resultado", "Recorrente", "Com desembolso", "Ativo", None],
    ["04", None, 1, "Operação CT", "Não", None, None, None, None, "Ativo", None],
    ["04.01", "04", 2, "Logística CT", "Não", None, None, None, None, "Ativo", None],
    ["04.01.01", "04.01", 3, "Fretes e carretos CT", "Sim", "Variável", "Operacional", "Não recorrente", "Com desembolso", "Ativo", "no de sistema"],
]


def gravar(caminho, linhas):
    wb = Workbook()
    leia = wb.active
    leia.title = "Leia-me"
    leia["A1"] = "Planilha de teste. A aba certa e a Cadastro."
    ab = wb.create_sheet("Cadastro")
    ab["A1"] = "Cadastro mestre de centros (teste)"
    ab.append([])
    ab.append(CABECALHO)
    for l in linhas:
        ab.append(l)
    wb.save(caminho)


if __name__ == "__main__":
    pasta = sys.argv[1]
    os.makedirs(pasta, exist_ok=True)
    if "--nomes-do-manual" in sys.argv:
        # Para as figuras do manual: os nomes sem o sufixo de teste, como numa conta de verdade.
        LINHAS = [[(c.replace(" CT", "") if isinstance(c, str) else c) for c in l] for l in LINHAS]
    gravar(os.path.join(pasta, "planilha-de-centros.xlsx" if "--nomes-do-manual" in sys.argv else "centros-ct.xlsx"), LINHAS)
    defeito = [list(l) for l in LINHAS]
    defeito.append(["05.01", "99.99", 2, "Orfao CT", "Sim", "Fixa", None, None, None, "Ativo", None])
    defeito.append(["05.02", "01", 2, "Estranho CT", "Sim", "Mensalzinho", None, None, None, "Ativo", None])
    gravar(os.path.join(pasta, "centros-ct-defeito.xlsx"), defeito)
    print("ok")
