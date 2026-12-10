import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {mergeProductEdit,productEditBase} from '../lib/product-edit.ts';

const original={id:'p1',name:'Pillow',barcode:'PL-01',category:'Pillows',subcategory:'',size:'',price:19900,cost:6000,min:2,sub:'Pattern',stock:0,image:'old.jpg',version:1};

test('saving details after a stock/image update preserves those changes',()=>{
  const latest={...original,stock:2,image:'new.jpg',version:3};
  const result=mergeProductEdit(productEditBase(original),{...original,name:'New pillow'},latest);
  assert.deepEqual(result.conflicts,[]);
  assert.equal(result.product.name,'New pillow');
  assert.equal(result.product.stock,2);
  assert.equal(result.product.image,'new.jpg');
  assert.equal(result.product.version,3);
});

test('non-overlapping detail edits from two devices are merged',()=>{
  const result=mergeProductEdit(productEditBase(original),{...original,name:'New pillow'},{...original,price:24900,version:2});
  assert.deepEqual(result.conflicts,[]);
  assert.equal(result.product.name,'New pillow');
  assert.equal(result.product.price,24900);
});

test('overlapping edits require review; recovered draft keeps user input and unrelated latest changes',()=>{
  const latest={...original,name:'Other name',cost:7000,version:2};
  const draft={...original,name:'My name'};
  const recovered=mergeProductEdit(productEditBase(original),draft,latest);
  assert.deepEqual(recovered.conflicts,['name']);
  assert.equal(recovered.product.name,'My name');
  assert.equal(recovered.product.cost,7000);
  const reviewed=mergeProductEdit(productEditBase(latest),recovered.product,latest);
  assert.deepEqual(reviewed.conflicts,[]);
});

test('a concurrent edit to the same desired value is already compatible',()=>{
  assert.deepEqual(mergeProductEdit(original,{...original,name:'Same'},{...original,name:'Same',version:2}).conflicts,[]);
});

const route=readFileSync(new URL('../app/api/pos/route.ts',import.meta.url),'utf8');
const update=route.match(/prepare\('(UPDATE products SET stock=CASE WHEN version=\? AND active=1 THEN stock\+\? ELSE -1 END,version=version\+1 WHERE id=\?)'\)/)?.[1];
assert.ok(update,'stock update must retain its atomic version guard');
function database(){
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE products(id TEXT PRIMARY KEY,stock INTEGER CHECK(stock>=0),version INTEGER,active INTEGER);CREATE TABLE moves(qty INTEGER);INSERT INTO products VALUES (\'p1\',0,2,1)');
  return db;
}

test('stock adjustment uses the latest version after an unrelated metadata update',()=>{
  const db=database();
  try{db.exec('BEGIN');db.prepare(update).run(2,2,'p1');db.exec('INSERT INTO moves VALUES (2);COMMIT');
    assert.equal(db.prepare('SELECT stock FROM products').get().stock,2);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM moves').get().n,1);
  }finally{db.close();}
});

test('a stock race rolls back both quantity and movement history',()=>{
  const db=database();
  try{
    db.exec('BEGIN');
    assert.throws(()=>{db.prepare(update).run(1,2,'p1');db.exec('INSERT INTO moves VALUES (2)');},/CHECK constraint/);
    db.exec('ROLLBACK');
    assert.equal(db.prepare('SELECT stock FROM products').get().stock,0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM moves').get().n,0);
  }finally{db.close();}
});
