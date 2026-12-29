import {test} from 'node:test'
import assert from 'node:assert/strict'
import {deployedVersion,waitForVersion} from './verify-deploy.mjs'

test('Combat deployment waits through stale responses and fails closed',async()=>{
  assert.throws(()=>deployedVersion('{"type":"other"}'))
  const id=deployedVersion('{"type":"deploy","worker_name":"mutts-combat","version_id":"new"}\n')
  const versions=['old','new','old','new','new']
  const request=async()=>Response.json({id:versions.shift()})
  await waitForVersion('https://example.test',id,request,async()=>{})
  assert.equal(versions.length,0)
  await assert.rejects(waitForVersion('https://example.test',id,request,async()=>{},2),/stabilize/)
})
