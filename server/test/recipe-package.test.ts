import {test} from 'node:test';
import assert from 'node:assert/strict';
import {zipSync, strToU8} from 'fflate';
import {readRecipePackage} from '../../web/app/admin/recipe-package.js';

const recipe = {id:'escabeche-tilapia',name:'Sweet-and-Sour Tilapia',fishIds:['tilapia'],category:'Fried',difficulty:'Easy',minutes:30,servings:3,ingredients:['600 g tilapia'],steps:['Prepare.','Cook.'],source:'Original recipe',image:'cover.png',stepImages:['one.png','two.png']};
function archive(change = {}, prefix = '', extras: Record<string,Uint8Array> = {}) {
  return zipSync({[prefix+'recipe.json']:strToU8(JSON.stringify({...recipe,...change})),[prefix+'cover.png']:new Uint8Array([1]),[prefix+'one.png']:new Uint8Array([2]),[prefix+'two.png']:new Uint8Array([3]),...extras});
}
test('imports flat and folder packages, ignoring nested ZIPs', () => {
  for (const prefix of ['', 'package/']) {
    const result = readRecipePackage(archive({},prefix,{[prefix+'old.zip']:new Uint8Array([0])}),['tilapia']);
    assert.equal(result.recipe.id,recipe.id); assert.equal(result.pictures.size,3); assert.deepEqual(result.steps,['one.png','two.png']);
  }
});
test('imports missing cover as a warning, but rejects unknown fish and mismatched edit IDs', () => {
  const partial=readRecipePackage(archive({image:'missing.png'}),['tilapia']);
  assert.equal(partial.cover,null); assert.equal(partial.pictures.size,2); assert.match(partial.warnings.join(' '),/missing.png/);
  assert.throws(()=>readRecipePackage(archive(),['bangus']),/fish species/);
  assert.throws(()=>readRecipePackage(archive(),['tilapia'],'fried-tilapia'),/Open that recipe/);
});
test('rejects unsafe paths but accepts incomplete step image lists', () => {
  assert.throws(()=>readRecipePackage(archive({},'',{'../unsafe.txt':strToU8('bad')}),['tilapia']),/unsafe/);
  const result=readRecipePackage(archive({stepImages:['one.png']}),['tilapia']);
  assert.deepEqual(result.steps,['one.png',null]); assert.match(result.warnings.join(' '),/Step 2/);
});
test('imports text-only recipe packages and skips empty pictures', () => {
  const textOnly=zipSync({'recipe.json':strToU8(JSON.stringify(recipe))});
  const result=readRecipePackage(textOnly,['tilapia']);
  assert.equal(result.recipe.name,recipe.name); assert.equal(result.cover,null); assert.equal(result.pictures.size,0);
  assert.deepEqual(result.steps,[null,null]); assert.equal(result.warnings.length,3);
  const empty=readRecipePackage(archive({},'',{'one.png':new Uint8Array()}),['tilapia']);
  assert.deepEqual(empty.steps,[null,'two.png']);
});
test('alerts on an empty ZIP, empty manifest or recipe without required content', () => {
  assert.throws(()=>readRecipePackage(zipSync({}),['tilapia']),/ZIP is empty/);
  assert.throws(()=>readRecipePackage(archive({},'',{'recipe.json':strToU8('   ')}),['tilapia']),/recipe.json is empty/);
  assert.throws(()=>readRecipePackage(archive({steps:[],ingredients:[]}),['tilapia']),/Invalid recipe.json/);
});
test('accepts one same-stem image with a changed extension and reports it', () => {
  const result=readRecipePackage(archive({image:'cover.jpg'}),['tilapia']);
  assert.equal(result.cover,'cover.png'); assert.equal(result.warnings.length,1);
});
test('keeps nutrition text separate from structured nutrition', () => {
  const result=readRecipePackage(archive({},'',{'nutrition.txt':strToU8('Not calculated.')}),['tilapia']);
  assert.equal(result.recipe.nutrition,undefined); assert.equal(result.nutritionNote,'Not calculated.');
});
test('rejects duplicate manifests and invalid recipe values', () => {
  assert.throws(()=>readRecipePackage(archive({},'',{'other/recipe.json':strToU8('{}')}),['tilapia']),/exactly one/);
  assert.throws(()=>readRecipePackage(archive({minutes:-1}),['tilapia']),/Invalid recipe.json/);
});
