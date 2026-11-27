import test from 'node:test'
import assert from 'node:assert/strict'
import {ddliStockNumber,ddliStockFixed,ddliStockPercent,ddliStockTickerRow,ddliStockWatchlistRow} from '../src/itab-2331-stock-feedback.mjs'

const percent=value=>ddliStockPercent(value,ddliStockFixed(value))

test('missing and invalid quote values are unavailable, never zero or a percentage',()=>{
  for(const value of [null,undefined,'','  ','--',NaN,Infinity]){
    assert.equal(ddliStockNumber(value),false)
    assert.equal(ddliStockFixed(value),'—')
    assert.equal(percent(value),'—')
  }
})

test('real zero, negative one hundred and normal values remain visible',()=>{
  for(const [value,formatted] of [[0,'0.00'],['0','0.00'],[-100,'-100.00'],[54.08,'54.08'],['1.69','1.69']]){
    assert.equal(ddliStockNumber(value),true)
    assert.equal(ddliStockFixed(value),formatted)
    assert.equal(percent(value),formatted+'%')
  }
})

test('a missing quote never takes another requested instrument by array position',()=>{
  const requested=['0.399001','0.399006']
  const response=[{f12:'399006',f13:0,f14:'创业板指',f2:2292.49,f3:-1.19}]
  const byId=new Map(response.map(row=>[`${row.f13}.${row.f12}`,row]))
  const names=new Map([['0.399001','深证成指'],['0.399006','创业板指']])
  const result=requested.map(id=>ddliStockTickerRow(id,byId,(id,name)=>name||names.get(id)))
  assert.deepEqual(result,[
    {secid:'0.399001',name:'深证成指',price:undefined,pct:undefined},
    {secid:'0.399006',name:'创业板指',price:2292.49,pct:-1.19}
  ])
  assert.equal(ddliStockFixed(result[0].price),'—')
  assert.equal(percent(result[0].pct),'—')
  assert.equal(ddliStockFixed(result[1].price),'2292.49')
  assert.equal(percent(result[1].pct),'-1.19%')
})

test('a missing watchlist quote keeps its identity and discards previous prices',()=>{
  const stock={Code:'300075',MktNum:'0',SecurityTypeName:'深A',SecurityType:'2'}
  const previous={f12:'300075',f13:0,f14:'数字政通',f2:8.73,f3:-1.13,f4:-0.1}
  const row=ddliStockWatchlistRow(stock,previous)
  assert.equal(row.f12,'300075')
  assert.equal(row.f13,'0')
  assert.equal(row.f14,'数字政通')
  assert.equal(`${row.MktNum??row.f13}.${row.Code??row.f12}`,'0.300075')
  assert.equal(row.f2,undefined)
  assert.equal(row.f3,undefined)
  assert.equal(row.f4,undefined)
  assert.equal(ddliStockFixed(row.f2),'—')
  assert.equal(percent(row.f3),'—')
  assert.equal(ddliStockWatchlistRow({...stock,Name:'数字政通'}).f14,'数字政通')
  assert.equal(ddliStockWatchlistRow(stock).f14,'300075')
})
