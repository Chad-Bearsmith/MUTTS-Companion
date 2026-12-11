// Build 370 materializes inline native images as world assets. Fingerprint the
// original bytes so library updates can recognize each field independently.
async function fingerprint(bytes){
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
}

function imageFingerprint(art){
  return fingerprint(Uint8Array.from(globalThis.atob(art.slice(art.indexOf(',')+1)),c=>c.charCodeAt(0)))
}

export async function newArtwork(art,prototypeToken){
  if(!art)return {}
  return {img:art,prototypeToken:{...prototypeToken,texture:{src:art}},flags:{mutts:{importedPortrait:await imageFingerprint(art)}}}
}

async function matchesImported(src,previous,defaultImage){
  if(!previous)return !src || src===defaultImage
  if(!src)return false
  if(src.startsWith('data:image/'))return await imageFingerprint(src)===previous
  // File-picker paths, remote URLs and wildcard patterns are local art choices.
  const prefix='worlds/'+globalThis.game.world.id+'/assets/actors/'
  if(!src.startsWith(prefix) || !/^[\w-]+\.(png|jpe?g|gif|webp)$/i.test(src.slice(prefix.length)))return false
  try{
    const response=await globalThis.fetch(globalThis.foundry.utils.getRoute(src))
    if(!response.ok)return false
    const file=await response.blob()
    return file.size<=1048576 && await fingerprint(await file.arrayBuffer())===previous
  }catch{return false}
}

// Foundry may save the same bytes under separate actor and token filenames.
export async function zonePortraitUpdate(actor,art,path){
  const defaults=actor.constructor.getDefaultArtwork(actor._source)
  const token=actor.prototypeToken,src=token.texture.src
  const follow=!token.randomImg && (src===actor.img ||
    await matchesImported(src,actor.system.art ? await imageFingerprint(actor.system.art) : null,defaults.texture.src))
  return {'system.art':art??null,img:path||defaults.img,
    'prototypeToken.texture.src':follow?path||defaults.texture.src:src}
}

export async function updatedArtwork(actor,source,art){
  const previous=actor.getFlag('mutts','importedPortrait')
  const next=art?await imageFingerprint(art):null
  const zone=actor.type==='environment'
  const local=zone ? actor.system.art??undefined : JSON.parse(actor.system.portable).sheet.art
  if((previous===next && local===art) || (!previous && !next && !local))return {}
  const defaults=actor.constructor.getDefaultArtwork(actor._source)
  const token=actor.prototypeToken
  const [portraitMatches,tokenMatches]=await Promise.all([
    matchesImported(actor.img,previous,defaults.img),
    !token.randomImg && matchesImported(token.texture.src,previous,defaults.texture.src)
  ])
  const changes={'flags.mutts.importedPortrait':next}
  if(portraitMatches && previous!==next)changes.img=art??defaults.img
  if(tokenMatches && previous!==next)changes['prototypeToken.texture.src']=art??defaults.texture.src
  else if(changes.img)changes['prototypeToken.texture.src']=token.texture.src // Suppress Foundry's implicit token update.
  if(zone){
    // Keep independently chosen Foundry portraits and their portable copy together.
    if(portraitMatches)changes['system.art']=art??null
  }else if(!portraitMatches){
    const locallyEdited=local ? await imageFingerprint(local)!==previous : !!previous
    if(locallyEdited){
      // An owner also changed the portable portrait using the MUTTS sheet editor.
      const stored=JSON.parse(source.system.portable)
      if(local)stored.sheet.art=local
      else delete stored.sheet.art
      changes['system.portable']=JSON.stringify(stored)
    }
  }
  return changes
}
