type ParcelSale = {
  customer_name?: string;
  shipping_address?: string;
  customer_address?: string;
  customer_phone?: string;
  items: { id?: string; name?: string; barcode?: string; qty: number }[];
};

export type ParcelService = 'registered' | 'ems';

export default function ParcelLabel({sale, service}: {sale: ParcelSale; service: ParcelService}) {
  return (
    <section className="receipt-parcel-document" aria-label="เอกสารพัสดุ">
      <header className="parcel-heading">
        <div className="parcel-brand">
          <img src="/brand/wannabun-logo-transparent.png" alt="" width={42} height={54}/>
          <div>
            <strong>Wannabun</strong>
            <p>ใบติดหน้ากล่องพัสดุ</p>
          </div>
        </div>
        <strong className="parcel-service">{service === 'ems' ? 'EMS' : 'ส่งลงทะเบียน'}</strong>
      </header>
      <section className="parcel-sender">
        <h2>ผู้ส่ง</h2>
        <strong>บริษัทอีโก้แบ็ค จำกัด (แผนกออนไลน์)</strong>
        <p>98 หมู่ 5 ต.สามง่าม อ.ดอนตูม จ.นครปฐม 73150</p>
        <p>โทร 065-5670858</p>
      </section>
      <section className="parcel-recipient">
        <h2>ผู้รับ</h2>
        <strong>{sale.customer_name}</strong>
        <p className="parcel-address">{sale.shipping_address || sale.customer_address}</p>
        <p>โทร. {sale.customer_phone || '—'}</p>
      </section>
      <section className="parcel-items">
        <h2>รายการคำสั่งซื้อ</h2>
        <ul>
          {sale.items.map((item, index) => (
            <li key={index}>
              <span>{item.name || item.barcode || item.id || 'สินค้า'}</span>
              <strong>× {item.qty}</strong>
            </li>
          ))}
        </ul>
      </section>
    </section>
  );
}
