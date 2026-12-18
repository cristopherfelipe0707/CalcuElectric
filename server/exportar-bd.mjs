// Exporta la estructura y los datos de la base MySQL (.env) a un archivo Excel (.local/CalcuElectric_BD.xlsx).
// Uso: npm run db:export
import {execFileSync} from 'node:child_process'
import {mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import mysql from 'mysql2/promise'

const {DB_HOST,DB_PORT,DB_NAME,DB_USER,DB_PASSWORD,DB_SSL}=process.env
for(const [k,v] of Object.entries({DB_HOST,DB_NAME,DB_USER,DB_PASSWORD}))
 if(!v)throw Error('Falta la variable '+k+' en .env')

const conn=await mysql.createConnection({
 host:DB_HOST,port:Number(DB_PORT??3306),user:DB_USER,password:DB_PASSWORD,database:DB_NAME,
 ssl:DB_SSL==='true'?{minVersion:'TLSv1.2'}:undefined,decimalNumbers:true,dateStrings:true,timezone:'Z'
})

// Lee todas las tablas y columnas desde MySQL para armar las hojas del Excel
const sheets=[]
try{
 const [tables]=await conn.query("SHOW FULL TABLES WHERE Table_type='BASE TABLE'")
 const tableNames=tables.map(t=>Object.values(t)[0]).sort()
 const [cols]=await conn.query(
  "SELECT TABLE_NAME,COLUMN_NAME,COLUMN_TYPE,IS_NULLABLE,COLUMN_KEY,COLUMN_DEFAULT,EXTRA FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? ORDER BY TABLE_NAME,ORDINAL_POSITION",
  [DB_NAME]
 )

 const summaryRows=[['Tabla','Filas','Columnas']]
 const dictRows=[['Tabla','Columna','Tipo','Nulo','Clave','Por defecto','Extra']]
 for(const c of cols){
  dictRows.push([c.TABLE_NAME,c.COLUMN_NAME,c.COLUMN_TYPE,c.IS_NULLABLE,c.COLUMN_KEY,c.COLUMN_DEFAULT??'',c.EXTRA])
 }

 const tableSheets=[]
 for(const name of tableNames){
  const [rows]=await conn.query('SELECT * FROM ??',[name])
  const tableCols=cols.filter(c=>c.TABLE_NAME===name).map(c=>c.COLUMN_NAME)
  summaryRows.push([name,rows.length,tableCols.length])
  const body=rows.map(r=>tableCols.map(col=>{
   if(name==='usuarios'&&col==='clave_hash')return '[cifrada scrypt]'
   const val=r[col]
   if(val===null||val===undefined)return ''
   if(typeof val==='object')return JSON.stringify(val)
   return val
  }))
  tableSheets.push({name,rows:[tableCols,...body]})
 }

 sheets.push({name:'Resumen',rows:summaryRows})
 sheets.push({name:'Diccionario',rows:dictRows})
 sheets.push(...tableSheets)
}finally{
 await conn.end()
}

mkdirSync('.local',{recursive:true})
const outPath=resolve('.local/CalcuElectric_BD.xlsx')

// Script en Python (stdlib) que arma el archivo .xlsx sin depender de librerias externas
const py=`
import json, sys, zipfile
from xml.sax.saxutils import escape

data = json.load(sys.stdin)
out = sys.argv[1]

def col_letter(idx):
    s = ""
    while idx > 0:
        idx, rem = divmod(idx - 1, 26)
        s = chr(65 + rem) + s
    return s

def safe_sheet_name(name, used):
    clean = "".join(c for c in name if c not in '\\\\/?*[]:')[:31] or "Hoja"
    base = clean
    i = 1
    while clean.lower() in used:
        suffix = f"_{i}"
        clean = base[:31 - len(suffix)] + suffix
        i += 1
    used.add(clean.lower())
    return clean

def build_sheet_xml(rows):
    parts = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
             '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>']
    for r_idx, row in enumerate(rows, start=1):
        style = '1' if r_idx == 1 else '0'
        cells = []
        for c_idx, val in enumerate(row, start=1):
            ref = f"{col_letter(c_idx)}{r_idx}"
            if isinstance(val, bool):
                cells.append(f'<c r="{ref}" s="{style}" t="n"><v>{1 if val else 0}</v></c>')
            elif isinstance(val, (int, float)) and val == val:
                cells.append(f'<c r="{ref}" s="{style}" t="n"><v>{val}</v></c>')
            else:
                text = escape(str(val))
                cells.append(f'<c r="{ref}" s="{style}" t="inlineStr"><is><t>{text}</t></is></c>')
        parts.append(f'<row r="{r_idx}">{"".join(cells)}</row>')
    parts.append('</sheetData></worksheet>')
    return "".join(parts)

used = set()
for s in data:
    s["title"] = safe_sheet_name(s["name"], used)

with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    ct = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
          '<Default Extension="xml" ContentType="application/xml"/>',
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
          '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>']
    for idx in range(1, len(data) + 1):
        ct.append(f'<Override PartName="/xl/worksheets/sheet{idx}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>')
    ct.append('</Types>')
    z.writestr("[Content_Types].xml", "".join(ct))

    z.writestr("_rels/.rels",
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        '</Relationships>')

    z.writestr("xl/styles.xml",
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
        '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'
        '</styleSheet>')

    wb = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>']
    rels = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">']
    for idx, s in enumerate(data, start=1):
        wb.append(f'<sheet name="{escape(s["title"])}" sheetId="{idx}" r:id="rId{idx}"/>')
        rels.append(f'<Relationship Id="rId{idx}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{idx}.xml"/>')
        z.writestr(f"xl/worksheets/sheet{idx}.xml", build_sheet_xml(s["rows"]))
    wb.append('</sheets></workbook>')
    rels.append('<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>')
    rels.append('</Relationships>')
    z.writestr("xl/workbook.xml", "".join(wb))
    z.writestr("xl/_rels/workbook.xml.rels", "".join(rels))
`

execFileSync('python',['-c',py,outPath],{input:JSON.stringify(sheets),stdio:['pipe','inherit','inherit']})
console.log('Excel exportado en:',outPath,'('+sheets.length+' hojas)')
