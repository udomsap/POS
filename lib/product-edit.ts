export const productEditFields = ['name','barcode','category','subcategory','size','price','cost','min','sub'] as const;

export function productEditBase(product:Record<string,any>){
  return Object.fromEntries(productEditFields.map(field=>[field,product[field]??'']));
}

// Merge only fields the editor changed, preserving concurrent stock/image edits
// and unrelated detail changes made by another editor.
export function mergeProductEdit(base:Record<string,any>,draft:Record<string,any>,current:Record<string,any>){
  const product={...current};
  const conflicts:string[]=[];
  for(const field of productEditFields){
    const before=base[field]??'',wanted=draft[field]??'',latest=current[field]??'';
    if(wanted===before)continue;
    if(latest!==before&&latest!==wanted)conflicts.push(field);
    product[field]=wanted;
  }
  return {product,conflicts};
}
