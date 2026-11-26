import { EmailService } from '../services/EmailService';
import dotenv from 'dotenv';
dotenv.config();

async function runLiveTest() {
  console.log('Enviando correo de prueba con EmailService...');
  const result = await EmailService.sendEmail({
    to: 'email@ingmayracastillo.com', // Envio a si mismo para probar inbox
    subject: '✅ Prueba de Correo Institucional CRM Mayra Castillo',
    html: EmailService.getDocumentDeliveryHtml({
      clientName: 'Ing. Mayra Castillo',
      documentTitle: 'Comprobante de Verificación SMTP - Sistema Contable',
      notes: 'La conexión SMTP con smtp.ingmayracastillo.com puerto 465 SSL ha sido configurada y verificada exitosamente.',
    }),
  });

  console.log('Resultado del envio:', result);
  process.exit(result.success ? 0 : 1);
}

runLiveTest();
