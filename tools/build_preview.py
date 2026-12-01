"""Build the offline one-file preview from the same source modules."""
from pathlib import Path
import json
import re
import sys
root=Path(__file__).resolve().parents[1]
docs=root/'docs'
def stripped(path):
    s=(docs/path).read_text(encoding='utf-8')
    s=re.sub(r'^import .*?;\s*$', '', s, flags=re.M)
    return re.sub(r'\bexport\s+(?=(?:const|function|class)\b)', '', s)
data=stripped('chemistry/data.js')
eq=stripped('chemistry/equilibrium.js')
bal=stripped('chemistry/balance.js')
ops=stripped('chemistry/operations.js')
workflow=stripped('chemistry/workflow.js')
interaction=stripped('chemistry/interaction.js')
scene=stripped('chemistry/scene.js')
dry=stripped('chemistry/dry.js')
thermal=stripped('chemistry/thermal.js')
study=stripped('chemistry/study.js')
gas=stripped('chemistry/gas.js')
worker=data+'\n'+eq+'\n'+stripped('chemistry/worker.js')
app=stripped('app.js').replace("new Worker(new URL('./chemistry/worker.js',import.meta.url),{type:'module'})",
    "new Worker(URL.createObjectURL(new Blob(["+json.dumps(worker,ensure_ascii=False)+"],{type:'text/javascript'})))")
html=(docs/'index.html').read_text(encoding='utf-8').replace('<link rel="stylesheet" href="./style.css">','<style>\n'+(docs/'style.css').read_text(encoding='utf-8')+'\n</style>')
html=html.replace('<script type="module" src="./app.js"></script>','<script>\n(()=>{\n'+data+'\n'+eq+'\n'+bal+'\n'+ops+'\n'+workflow+'\n'+interaction+'\n'+scene+'\n'+dry+'\n'+thermal+'\n'+study+'\n'+gas+'\n'+app+'\n})();\n</script>')
out=Path(sys.argv[1]) if len(sys.argv)>1 else root/'OpenChemLab-preview.html'
out.write_text(html,encoding='utf-8')
print(out)
