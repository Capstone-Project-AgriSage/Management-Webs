import type { ReactNode } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import FilterSelect from '@/components/ui/FilterSelect'
import { saveBlob } from '@/api/client'

type Sheet = (string | number)[][]

// SpreadsheetML keeps amounts numeric and treats customer-entered text as literal strings.
function download(name: string, rows: Sheet) {
  const escape = (s: string) => s.replace(/[^\x20-\uD7FF\uE000-\uFFFD\t\n\r]/gu, '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const body = rows.map((row, i) => '<Row>' + row.map(value =>
    '<Cell' + (i ? '' : ' ss:StyleID="Header"') + '><Data ss:Type="' + (typeof value === 'number' ? 'Number' : 'String') + '">' + escape(String(value)) + '</Data></Cell>'
  ).join('') + '</Row>').join('')
  const xml = '<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>' +
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
    '<Styles><Style ss:ID="Header"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#16804B" ss:Pattern="Solid"/></Style></Styles>' +
    '<Worksheet ss:Name="Công nợ"><Table>' + rows[0].map(() => '<Column ss:Width="145"/>').join('') + body + '</Table></Worksheet></Workbook>'
  saveBlob(new Blob([xml], { type: 'application/vnd.ms-excel' }), name + '.xml')
}

export function ReportTools({ children, reset, refresh, name, rows, loading }: {
  children: ReactNode; reset: () => void; refresh: () => void; name: string; rows: Sheet; loading: boolean
}) {
  return <div className="dr-tools">
    <div className="dr-fields">{children}</div>
    <div className="dr-actions">
      <button onClick={reset}>Đặt lại</button>
      <button onClick={refresh} disabled={loading} aria-label="Làm mới" title="Làm mới"><RefreshCw size={16} /></button>
      <button className="inline-flex items-center gap-2 font-semibold text-emerald-700 disabled:opacity-50" disabled={loading || rows.length < 2}
        onClick={() => download(name, rows)} title="Tất cả các trang theo bộ lọc hiện tại (Excel XML)"><Download size={16}/>Xuất Excel tab này</button>
    </div>
  </div>
}

export function Choice({ title, value, change, options }: {
  title: string; value: string; change: (value: string) => void; options: [string, string][]
}) {
  return <FilterSelect label={title} labelPlacement="above" value={value} onChange={change}
    options={options.map(([value, label]) => ({ value, label }))} />
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="dr-panel"><h3>{title}</h3>{children}</section>
}
