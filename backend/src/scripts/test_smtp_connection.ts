import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
dotenv.config();

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.ingmayracastillo.com',
  port: Number(process.env.SMTP_PORT) || 465,
  secure: process.env.SMTP_SECURE === 'true' || true,
  auth: {
    user: process.env.SMTP_USER || 'email@ingmayracastillo.com',
    pass: process.env.SMTP_PASS || 'ebQj1m-8gmokr-dugtnk',
  },
  tls: {
    rejectUnauthorized: false, // Permitir certificados del hosting
  },
});

async function testConnection() {
  console.log('Probando conexion SMTP con smtp.ingmayracastillo.com...');
  try {
    const verified = await transporter.verify();
    console.log('✅ Conexion SMTP verificada con exito:', verified);
  } catch (error: any) {
    console.error('❌ Error verificando conexion SMTP:', error.message);
  }
}

testConnection();
