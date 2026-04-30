import express from 'express';
import {
  getFaqSettings,
  getGlobalSettings,
  getOtherAppsSettings,
  getTermsConditionsSettings,
} from '../controllers/globalSettingsController.js';

const router = express.Router();

router.get('/faq', getFaqSettings);
router.get('/other-apps', getOtherAppsSettings);
router.get('/terms-conditions', getTermsConditionsSettings);
router.get('/', getGlobalSettings);

export default router;
