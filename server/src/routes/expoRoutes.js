const express = require("express");
const expoController = require("../controllers/expoController");

const router = express.Router();

router.get("/expo/:numero", expoController.getExpo);

module.exports = router;
