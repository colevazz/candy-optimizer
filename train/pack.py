"""Packs the two trained models into src/model.js. usage: pack.py model.json digits_model.json"""
import json,sys,os
m=json.load(open(sys.argv[1])); m['digits']=json.load(open(sys.argv[2]))
open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'../src/model.js'),'w').write('// Trained weights: board squares and goal pictures (train/train.py), digits (train/digits.py). Generated file.\nconst VISION_MODEL = '+json.dumps(m)+";\nif (typeof module !== 'undefined') module.exports = VISION_MODEL;\n")
