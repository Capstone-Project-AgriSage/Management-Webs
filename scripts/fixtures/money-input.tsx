import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import MoneyInput from '../../src/components/ui/MoneyInput'
function Harness() {
  const [value, setValue] = useState('')
  return <><MoneyInput aria-label="Tiền kiểm thử" value={value} onChange={setValue} /><output data-testid="raw-money">{value}</output></>
}
createRoot(document.getElementById('root')!).render(<Harness />)
