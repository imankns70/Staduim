import { ArrowLeft } from 'lucide-react';

export function ScoreGuide({ onDaily, onPredictions, onInvites }: {
  onDaily: () => void;
  onPredictions: () => void;
  onInvites: () => void;
}) {
  return (
    <div className="dashboard guide">
      <h2>راهنمای امتیازها</h2>
      <section>
        <h3>مسابقهٔ روزانه</h3>
        <p>هر چند بار که خواستی فوتبال ایران یا اروپا بازی کن. فقط بهترین دور امروزت بین هر دو دسته در جدول حساب می‌شود.</p>
        <div className="breakdown">
          <p>هر پاسخ درست یک ستاره<b>۲۰ امتیاز</b></p>
          <p>پاسخ اشتباه یا خالی<b>۰ امتیاز</b></p>
          <p>۵ پاسخ درست<b>۱۰۰ امتیاز</b></p>
        </div>
        <details><summary>رکورد چطور حساب می‌شه؟</summary><p>مثلاً اگر اول ۶۰ بگیری و بعد ۸۰، فقط ۲۰ امتیاز دیگر به جدول اضافه می‌شود. امتیاز کمتر رکوردت را پایین نمی‌آورد.</p>
        <p>نیمه‌شب تهران یک روز تازه شروع می‌شود و امتیازهای قبلی در پروفایل می‌مانند.</p></details>
        <button onClick={onDaily}>رفتن به مسابقه <ArrowLeft size={18}/></button>
      </section>
      <section>
        <h3>پیش‌بینی بازی‌ها</h3>
        <p>پیش از بسته شدن پیش‌بینی، تعداد گل‌های دو تیم را ثبت کن. ملاک، پایان وقت قانونی با وقت تلف‌شده است.</p>
        <div className="breakdown">
          <p>نتیجهٔ دقیق<b>۳۰ امتیاز</b></p>
          <p>فقط برنده یا مساوی درست<b>۱۰ امتیاز</b></p>
        </div>
        <details><summary>مثال پیش‌بینی</summary><p>مثلاً اگر برد ۲ بر ۱ را حدس بزنی و همان تیم ۳ بر ۱ ببرد، ۱۰ امتیاز می‌گیری. پیش‌بینی اشتباه صفر است.</p></details>
        <button onClick={onPredictions}>انتخاب بازی <ArrowLeft size={18}/></button>
      </section>
      <section>
        <h3>دعوت دوستان</h3>
        <p>لینک اختصاصی‌ات را برای دوستت بفرست. برای هر عضویت تأییدشده ۱۰ امتیاز می‌گیری. اگر دوستت در سه روز جداگانه بازی کند، ۲۵ امتیاز دیگر می‌گیری. در سه ماه بعد از ماه عضویت هم، هر ماهی که دست‌کم دو روز بازی کند ۲ امتیاز دیگر می‌گیری. هر ماه تا ۱۰ عضویت امتیاز دارد.</p>
        <button onClick={onInvites}>گرفتن لینک دعوت <ArrowLeft size={18}/></button>
      </section>
      <p>جدول ماهانه اول هر ماه شمسی ساعت ۰۰:۰۰ تهران از صفر شروع می‌شود. مجموع امتیازهای همهٔ ماه‌ها در پروفایل می‌ماند.</p>
      <details>
        <summary>منابع سؤال‌های فوتبال</summary>
        <p>نتایج و آمار از <a href="https://github.com/Abbasmo72/PersianGulfLeagueIran-Stats">آرشیو لیگ ایران</a> و <a href="https://github.com/openfootball/football.json">OpenFootball</a> است.</p>
        <p>فهرست بازیکنان و مربیان از <a href="https://www.github.com/jfjelstul/worldcup">Fjelstul World Cup Database</a>، <bdi>© 2023 Joshua C. Fjelstul, Ph.D.</bdi> گزیده، ترجمه و به سؤال تبدیل شده است. این اقتباس با مجوز <a href="https://creativecommons.org/licenses/by-sa/4.0/legalcode">CC BY-SA 4.0</a> منتشر می‌شود.</p>
      </details>
    </div>
  );
}
