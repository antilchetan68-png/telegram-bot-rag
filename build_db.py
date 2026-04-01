from langchain_community.document_loaders import PyPDFLoader
from langchain.text_splitter import RecursiveCharacterTextSplitter
from langchain_community.embeddings.fastembed import FastEmbedEmbeddings
from langchain_community.vectorstores import FAISS

PDF_PATH = "my_document.pdf"

# 1. Load PDF
loader = PyPDFLoader(PDF_PATH)
documents = loader.load()

# 2. Split
splitter = RecursiveCharacterTextSplitter(
    chunk_size=1000,
    chunk_overlap=200
)
texts = splitter.split_documents(documents)

# 3. Embeddings
embeddings = FastEmbedEmbeddings(model_name="BAAI/bge-small-en-v1.5")

# 4. Create DB
db = FAISS.from_documents(texts, embeddings)

# 5. Save DB
db.save_local("db")

print("✅ DB ban gaya bhai!")
