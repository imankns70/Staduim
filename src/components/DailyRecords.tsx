const fa = new Intl.NumberFormat('fa-IR');

export function DailyRecords({ dailyScore }: { dailyScore: number }) {
  return <div className="records">
    <div className="row"><strong>بهترین رکورد روز</strong><b>{fa.format(dailyScore)} از ۱۰۰</b></div>
    <div className="record-track" aria-hidden="true">
      {[20, 40, 60, 80, 100].map(points =>
        <span key={points} className={points <= dailyScore ? 'filled' : ''}/>
      )}
    </div>
    <small>{dailyScore === 100 ? 'امتیاز کامل گرفتی! برای تمرین باز هم بازی کن.' :
      'هر پاسخ درست ۲۰ امتیاز دارد. فقط بهترین دور حساب می‌شود.'}</small>
  </div>;
}
