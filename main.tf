provider "aws" {
  region = "us-east-1"
}

# VPC
resource "aws_vpc" "iot_vpc" {
  cidr_block           = "10.0.0.0/16"
  enable_dns_hostnames = true
  enable_dns_support   = true

  tags = {
    Name = "iot-vpc"
  }
}

# Subnet
resource "aws_subnet" "iot_subnet" {
  vpc_id                  = aws_vpc.iot_vpc.id
  cidr_block              = "10.0.1.0/24"
  map_public_ip_on_launch = true

  tags = {
    Name = "iot-subnet"
  }
}

# Internet Gateway
resource "aws_internet_gateway" "iot_igw" {
  vpc_id = aws_vpc.iot_vpc.id

  tags = {
    Name = "iot-igw"
  }
}

# Route Table
resource "aws_route_table" "iot_rt" {
  vpc_id = aws_vpc.iot_vpc.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.iot_igw.id
  }

  tags = {
    Name = "iot-rt"
  }
}

# Route Table Association
resource "aws_route_table_association" "iot_rta" {
  subnet_id      = aws_subnet.iot_subnet.id
  route_table_id = aws_route_table.iot_rt.id
}

# Security Group
resource "aws_security_group" "iot_sg" {
  name        = "iot-sg"
  description = "Allow inbound traffic for IoT App"
  vpc_id      = aws_vpc.iot_vpc.id

  ingress {
    description = "HTTP"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "App Port"
    from_port   = 3000
    to_port     = 3000
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "SSH"
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "iot-sg"
  }
}

# EC2 Instance
resource "aws_instance" "iot_server" {
  ami           = "ami-0c7217cdde317cfec" # Ubuntu 22.04 LTS
  instance_type = "t2.micro"
  subnet_id     = aws_subnet.iot_subnet.id
  vpc_security_group_ids = [aws_security_group.iot_sg.id]

  user_data = <<-EOF
              #!/bin/bash
              sudo apt-get update
              sudo apt-get install -y docker.io docker-compose
              sudo systemctl start docker
              sudo systemctl enable docker
              sudo usermod -aG docker ubuntu
              EOF

  tags = {
    Name = "iot-server"
  }
}

output "public_ip" {
  value = aws_instance.iot_server.public_ip
}
