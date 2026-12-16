import sys
from PIL import Image
prefix=sys.argv[1]; out=sys.argv[2]; idx=[int(x) for x in sys.argv[3].split(',')]
cols=int(sys.argv[4]) if len(sys.argv)>4 else 2
ims=[Image.open('%s_%02d.png'%(prefix,i)).convert('RGB') for i in idx]
w,h=ims[0].size; sc=640/w
tw,th=int(w*sc),int(h*sc)
rows=(len(ims)+cols-1)//cols
sh=Image.new('RGB',(tw*cols,th*rows))
for k,im in enumerate(ims):
    sh.paste(im.resize((tw,th)),((k%cols)*tw,(k//cols)*th))
sh.save(out)
