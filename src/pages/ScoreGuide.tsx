const rules = [
  ['پاسخ درست به سؤال آسان، متوسط یا سخت', '۱۰، ۱۵، ۲۰'],
  ['پاسخ غلط یا بی‌پاسخ', '۰'],
  ['پیش‌بینی دقیق تعداد گل هر دو تیم', '۳۰'],
  ['پیش‌بینی درست برد، باخت یا مساوی با تعداد گل متفاوت', '۱۰'],
  ['پیش‌بینی اشتباه نتیجه', '۰'],
  ['عضویت جدید و تأییدشدهٔ کانال از لینک دعوت', '۱۰ پیشنهادی'],
  ['شرکت همان عضو در مسابقهٔ روزانه در سه روز متفاوت', '۲۵ اضافه، پیشنهادی'],
];

export function ScoreGuide({ onBack }: { onBack: () => void }) {
  return (
    <section>
      <h2>راهنمای امتیازها</h2>
      <table className="score-guide">
        <thead><tr><th scope="col">فعالیت</th><th scope="col">امتیاز</th></tr></thead>
        <tbody>{rules.map(([activity, points]) => (
          <tr key={activity}><th scope="row">{activity}</th><td>{points}</td></tr>
        ))}</tbody>
      </table>
      <p>برای نمونه، ۶۰ امتیاز مسابقه، ۳۰ امتیاز یک پیش‌بینی دقیق و ۱۰ امتیاز یک عضویت تأییدشده، ۱۰۰ امتیاز می‌شود.</p>
      <button type="button" onClick={onBack}>بازگشت</button>
    </section>
  );
}
