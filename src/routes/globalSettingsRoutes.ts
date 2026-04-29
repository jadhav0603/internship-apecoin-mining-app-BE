import express from 'express';
import {
  getFaqSettings,
  getGlobalSettings,
} from '../controllers/globalSettingsController.js';

const router = express.Router();

router.get('/faq', getFaqSettings);
router.get('/', getGlobalSettings);

export default router;
