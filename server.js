const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');

// ── ความปลอดภัยพื้นฐาน ──
app.disable('x-powered-by'); // ไม่บอกใครว่าใช้ Express (ลดข้อมูลให้ผู้ไม่หวังดี)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');            // กันเบราว์เซอร์เดา MIME ผิด
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');                // กันเว็บอื่นฝังหน้าเราไปหลอกลูกค้า (clickjacking)
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// ตรวจว่าเป็นมือถือจริง (ไม่รวมแท็บเล็ต — แท็บเล็ตใช้เว็บเต็มสวยกว่า)
function isMobile(ua) {
  return /Mobi|Android|iPhone|iPod|Windows Phone|BlackBerry|Opera Mini|IEMobile/i.test(ua) &&
    !/iPad|Tablet/i.test(ua);
}

// บอต/เครื่องเก็บข้อมูล SEO และตัวดึงพรีวิวลิงก์ → ให้เว็บเต็มเสมอ (เนื้อหาครบ ดีต่อ SEO)
function isCrawler(ua) {
  return /googlebot|bingbot|duckduckbot|yandex|baiduspider|slurp|facebookexternalhit|twitterbot|linebot|line-poker|whatsapp|telegrambot|discordbot|applebot|petalbot|ahrefsbot|semrushbot|crawler|spider/i.test(ua);
}

// เลือกไฟล์หน้าแรกตามอุปกรณ์ (มือถือ = แอป, คอม/บอต = เว็บเต็ม)
function serveByDevice(req, res) {
  const ua = req.headers['user-agent'] || '';
  // ทางออกแบบบังคับด้วย query (?desktop=1 = เว็บเต็ม, ?app=1 = แอปมือถือ)
  if (req.query.desktop === '1') return res.sendFile(path.join(PUBLIC, 'index.html'));
  if (req.query.app === '1') return res.sendFile(path.join(PUBLIC, 'app.html'));
  const useApp = isMobile(ua) && !isCrawler(ua);
  res.sendFile(path.join(PUBLIC, useApp ? 'app.html' : 'index.html'));
}

// ตัวหาข่าวของแอปหลังร้าน (ต้องมาก่อน fallback ด้านล่าง)
app.use('/api/pet-news', require('./pet-news'));

// หน้าแรก "/" เลือกตามอุปกรณ์ (ต้องมาก่อน static ไม่งั้น static จะเสิร์ฟ index.html อัตโนมัติ)
app.get('/', serveByDevice);

// ไฟล์จริงทั้งหมด: รูป, /app.html, และโฟลเดอร์ย่อยที่มี index.html เช่น /blog/
app.use(express.static(PUBLIC));

// เส้นทางที่ไม่ตรงไฟล์ใดๆ → fallback ตามอุปกรณ์
app.get('*', serveByDevice);

app.listen(PORT, () => {
  console.log(`Perfect Pet House website running on port ${PORT}`);
});
