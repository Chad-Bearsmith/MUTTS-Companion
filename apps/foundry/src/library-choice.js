import { el, sheetDialog, showDialog } from './controls.js'

export async function chooseLibrary(title,context,props) {
  const url = globalThis.foundry.utils.getRoute('systems/mutts/reader/importer.js')
  const {mountChoice} = await import(/* @vite-ignore */ new URL(url,document.baseURI).href)
  const dialog = sheetDialog(title,props.filename ?? context)
  dialog.classList.add('library-choice')
  const host = el('div')
  host.className = 'choice-host'
  dialog.append(host)
  const unmount = mountChoice(host,{...props,close:()=>dialog.close()})
  dialog.addEventListener('close',unmount,{once:true})
  showDialog(dialog)
}
